import fs from "node:fs"
import path from "node:path"
import { getDb } from "@/lib/db"
import { memo } from "./cache"
import { ML_CLASSES, ML_HORIZON, buildFeatureTable } from "./features"
import { computeSeries } from "./indicators"
import { loadCandles } from "./store"
import { GRANULARITY, type Candle } from "./types"
import { parseXgbJson, predictMargins, softmaxWithTemperature, type XgbModel } from "./xgb"

export type ModelMetrics = {
  accuracy: number
  macroF1: number
  logLoss: number
  brier: number
  ece: number
  confusion: number[][]
  calibration: { bin: string; count: number; avgConfidence: number; accuracy: number }[]
  directionalEdge: {
    threshold: number
    signals?: number
    signalRate?: number
    hitRate?: number
    avgForwardReturnPct?: number
    avgDirectionalReturnPct?: number
  }[]
}

export type ModelMeta = {
  version: string
  objective: string
  createdAt: string
  features: string[]
  classes: string[]
  horizonBars: number
  horizonLabel: string
  timeframe: string
  temperature: number
  bestIteration: number
  nEstimators: number
  numBoostedRounds: number
  numFeatures: number
  splits: Record<"train" | "validation" | "test", { from: number; to: number; rows: number }>
  validation: ModelMetrics
  test: ModelMetrics
  testUncalibrated: { logLoss: number; accuracy: number }
  baseline: {
    majorityClass: number
    majorityAccuracy: number
    trainClassBalance: number[]
    valClassBalance: number[]
    testClassBalance: number[]
  }
  importance: { feature: string; gain: number; splits: number }[]
  modelFile: string
  oosFile: string
}

export type MlPrediction = {
  version: string
  timeframe: string
  asOf: number
  price: number
  horizonBars: number
  horizonLabel: string
  probabilities: { down: number; flat: number; up: number }
  logits: number[]
  temperature: number
  direction: "up" | "down" | "neutral"
  confidence: number
  edge: number
  isStrongSignal: boolean
  summary: string
  topFeatures: { feature: string; gain: number }[]
}

type Artifacts = { model: XgbModel; meta: ModelMeta }
const g = globalThis as typeof globalThis & { __quantModelArtifacts?: Artifacts }

function modelsDir() {
  return path.join(process.cwd(), "models")
}

export function loadModelArtifacts(): Artifacts {
  if (g.__quantModelArtifacts) return g.__quantModelArtifacts
  const meta = JSON.parse(fs.readFileSync(path.join(modelsDir(), "model_meta.json"), "utf8")) as ModelMeta
  const model = parseXgbJson(path.join(modelsDir(), "xgb_v1.json"))
  if (model.numFeature !== meta.features.length) {
    throw new Error(`Model/feature mismatch: model expects ${model.numFeature}, metadata lists ${meta.features.length}`)
  }
  const artifacts = { model, meta }
  g.__quantModelArtifacts = artifacts
  return artifacts
}

export function getModelMeta(): ModelMeta {
  return loadModelArtifacts().meta
}

export function dropFormingCandle(candles: Candle[], granularitySeconds: number, nowSec = Math.floor(Date.now() / 1000)): Candle[] {
  let end = candles.length
  while (end > 0 && candles[end - 1].time + granularitySeconds > nowSec) end -= 1
  return end === candles.length ? candles : candles.slice(0, end)
}

export function predictFromCandles(candles: Candle[]): MlPrediction {
  const { model, meta } = loadModelArtifacts()
  if (candles.length < 400) throw new Error("Not enough candles for model inference")
  const series = computeSeries(candles)
  const table = buildFeatureTable(candles, series)
  if (!table.rows.length) throw new Error("Feature table empty — insufficient history for inference")
  const idx = table.rows.length - 1
  const features = table.rows[idx]
  const margins = predictMargins(model, features)
  const probs = softmaxWithTemperature(margins, meta.temperature)
  const [pDown, pFlat, pUp] = probs
  const confidence = Math.max(...probs)
  const direction: MlPrediction["direction"] = pUp > pFlat && pUp > pDown ? "up" : pDown > pFlat && pDown > pUp ? "down" : "neutral"
  const edge = pUp - pDown
  const isStrongSignal = direction !== "neutral" && confidence >= 0.45
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`
  const summary =
    direction === "neutral"
      ? `Model sees a range-bound 48h: flat ${pct(pFlat)} is the most likely outcome.`
      : `Model leans ${direction} for the next ${meta.horizonBars}h: ${direction} ${pct(direction === "up" ? pUp : pDown)} vs flat ${pct(pFlat)}, opposite ${pct(direction === "up" ? pDown : pUp)}.`

  return {
    version: meta.version,
    timeframe: meta.timeframe,
    asOf: table.times[idx],
    price: candles[candles.length - 1].close,
    horizonBars: ML_HORIZON,
    horizonLabel: meta.horizonLabel,
    probabilities: { down: pDown, flat: pFlat, up: pUp },
    logits: margins,
    temperature: meta.temperature,
    direction,
    confidence,
    edge,
    isStrongSignal,
    summary,
    topFeatures: meta.importance.slice(0, 6).map((f) => ({ feature: f.feature, gain: f.gain })),
  }
}

export function logPrediction(prediction: MlPrediction) {
  try {
    getDb()
      .prepare(
        `INSERT INTO prediction_log (time, timeframe, p_up, p_flat, p_down, confidence, direction, grade, price, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(time, timeframe) DO UPDATE SET
           p_up = excluded.p_up, p_flat = excluded.p_flat, p_down = excluded.p_down,
           confidence = excluded.confidence, direction = excluded.direction,
           grade = excluded.grade, price = excluded.price, created_at = excluded.created_at`,
      )
      .run(
        prediction.asOf,
        prediction.timeframe,
        prediction.probabilities.up,
        prediction.probabilities.flat,
        prediction.probabilities.down,
        prediction.confidence,
        prediction.direction,
        prediction.isStrongSignal ? "strong" : "normal",
        prediction.price,
        Date.now(),
      )
  } catch {
    // Logging must never break the prediction response.
  }
}

export function getLatestPrediction(): MlPrediction {
  const sig = getDb()
    .prepare("SELECT COUNT(*) AS n, MAX(time) AS t FROM candles WHERE timeframe = '1h'")
    .get() as { n: number; t: number | null }
  const key = `prediction:1h:${sig.n}:${sig.t}`
  return memo(key, 45_000, () => {
    const candles = dropFormingCandle(loadCandles("1h"), GRANULARITY["1h"])
    const prediction = predictFromCandles(candles)
    logPrediction(prediction)
    return prediction
  })
}

export { ML_CLASSES }
