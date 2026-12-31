import { computeSeries, sma, type IndicatorSeries, type Nullable } from "./indicators"
import type { Candle } from "./types"

export const ML_HORIZON = 48 // 1h bars ahead (48 hours)
export const ML_UP_ATR = 1.0
export const ML_DOWN_ATR = 1.0
export const ML_CLASSES = ["down", "flat", "up"] as const
export const ML_MIN_INDEX = 225

export const FEATURE_NAMES = [
  "ret_1",
  "ret_3",
  "ret_6",
  "ret_12",
  "ret_24",
  "ret_48",
  "ema13_dist",
  "ema34_dist",
  "ema200_dist",
  "ema13_34",
  "ema34_200",
  "rsi",
  "rsi_slope",
  "macd_hist_atr",
  "macd_hist_chg",
  "atr_pct",
  "atr_ratio",
  "rvol",
  "vol_z",
  "range_pos",
  "body",
  "vwap24_dist",
  "hour_sin",
  "hour_cos",
  "dow_sin",
  "dow_cos",
  "above_ema200",
] as const

export type FeatureName = (typeof FEATURE_NAMES)[number]

export type LabelledRow = {
  time: number
  features: number[]
  /** 0 = down, 1 = flat, 2 = up (matches ML_CLASSES) */
  label: 0 | 1 | 2
  forwardReturn: number
}

function rollingStats(values: number[], period: number) {
  const mean: Nullable[] = new Array(values.length).fill(null)
  const std: Nullable[] = new Array(values.length).fill(null)
  // Stats of the prior `period` bars, excluding the current bar (causal).
  let sum = 0
  let sumSq = 0
  for (let i = 0; i < values.length; i += 1) {
    if (i >= period) {
      const m = sum / period
      const variance = Math.max(0, sumSq / period - m * m)
      mean[i] = m
      std[i] = Math.sqrt(variance)
    }
    sum += values[i]
    sumSq += values[i] * values[i]
    if (i >= period) {
      sum -= values[i - period]
      sumSq -= values[i - period] * values[i - period]
    }
  }
  return { mean, std }
}

export type FeatureTable = {
  times: number[]
  rows: number[][]
  labels: (0 | 1 | 2 | -1)[]
  forwardReturns: (number | null)[]
}

/**
 * Builds the causal feature matrix for every bar after warmup. Used identically by:
 * - scripts/build-dataset.ts (training data for XGBoost)
 * - lib/quant/model.ts (live inference at the latest bar)
 */
export function buildFeatureTable(
  candles: Candle[],
  series: IndicatorSeries = computeSeries(candles),
): FeatureTable {
  const n = candles.length
  const times: number[] = []
  const rows: number[][] = []
  const labels: (0 | 1 | 2 | -1)[] = []
  const forwardReturns: (number | null)[] = []
  if (n <= ML_MIN_INDEX) return { times, rows, labels, forwardReturns }

  const volumes = candles.map((c) => c.volume)
  const volStats = rollingStats(volumes, 20)
  const atrMean = sma(
    series.atr14.map((v) => (v === null ? 0 : v)),
    50,
  )

  // Rolling 24-bar VWAP (typical price weighted by volume).
  const vwap24: number[] = new Array(n).fill(0)
  let pvSum = 0
  let vSum = 0
  const pvs: number[] = []
  const vs: number[] = []
  for (let i = 0; i < n; i += 1) {
    const c = candles[i]
    const typical = (c.high + c.low + c.close) / 3
    const pv = typical * c.volume
    pvs.push(pv)
    vs.push(c.volume)
    pvSum += pv
    vSum += c.volume
    if (i >= 24) {
      pvSum -= pvs[i - 24]
      vSum -= vs[i - 24]
    }
    vwap24[i] = vSum > 0 ? pvSum / vSum : c.close
  }

  const seriesAt = (arr: Nullable[], i: number, fallback: number): number => {
    const v = arr[i]
    return v === null ? fallback : v
  }

  for (let i = ML_MIN_INDEX; i < n; i += 1) {
    const c = candles[i]
    const close = c.close
    const atrNow = series.atr14[i]
    const e13 = series.ema13[i]
    const e34 = series.ema34[i]
    const e200 = series.ema200[i]
    const rsiNow = series.rsi14[i]
    const histNow = series.macdHist[i]
    if (atrNow === null || e13 === null || e34 === null || e200 === null || rsiNow === null || histNow === null) {
      continue
    }
    const atrSafe = Math.max(atrNow, close * 1e-5)
    const prevHist = series.macdHist[i - 1] ?? histNow
    const rsiPrev = series.rsi14[i - 3] ?? rsiNow
    const volMean = volStats.mean[i]
    const volStd = volStats.std[i]
    const atrAvg = seriesAt(atrMean, i, atrNow)
    const date = new Date(c.time * 1000)
    const hour = date.getUTCHours() + date.getUTCMinutes() / 60
    const dow = date.getUTCDay()
    const range = Math.max(c.high - c.low, close * 1e-6)

    const features = [
      close / candles[i - 1].close - 1,
      close / candles[i - 3].close - 1,
      close / candles[i - 6].close - 1,
      close / candles[i - 12].close - 1,
      close / candles[i - 24].close - 1,
      close / candles[i - 48].close - 1,
      close / e13 - 1,
      close / e34 - 1,
      close / e200 - 1,
      e13 / e34 - 1,
      e34 / e200 - 1,
      rsiNow / 100,
      (rsiNow - rsiPrev) / 100,
      histNow / atrSafe,
      (histNow - prevHist) / atrSafe,
      atrSafe / close,
      atrAvg > 0 ? atrSafe / atrAvg : 1,
      series.rvol20[i] ?? 1,
      volMean !== null && volStd !== null && volStd > 0 ? (c.volume - volMean) / volStd : 0,
      (close - c.low) / range,
      (close - c.open) / range,
      (close - vwap24[i]) / atrSafe,
      Math.sin((2 * Math.PI * hour) / 24),
      Math.cos((2 * Math.PI * hour) / 24),
      Math.sin((2 * Math.PI * dow) / 7),
      Math.cos((2 * Math.PI * dow) / 7),
      close > e200 ? 1 : 0,
    ]

    if (features.some((v) => !Number.isFinite(v))) continue

    let forward: number | null = null
    let label: 0 | 1 | 2 | -1 = -1
    if (i + ML_HORIZON < n) {
      forward = candles[i + ML_HORIZON].close / close - 1
      const moveAtr = forward * close
      if (moveAtr > ML_UP_ATR * atrSafe) label = 2
      else if (moveAtr < -ML_DOWN_ATR * atrSafe) label = 0
      else label = 1
    }

    times.push(c.time)
    rows.push(features)
    labels.push(label)
    forwardReturns.push(forward)
  }

  return { times, rows, labels, forwardReturns }
}

export function labelledRows(table: FeatureTable): LabelledRow[] {
  const out: LabelledRow[] = []
  for (let i = 0; i < table.times.length; i += 1) {
    const label = table.labels[i]
    if (label === -1) continue
    out.push({
      time: table.times[i],
      features: table.rows[i],
      label: label as 0 | 1 | 2,
      forwardReturn: table.forwardReturns[i] ?? 0,
    })
  }
  return out
}
