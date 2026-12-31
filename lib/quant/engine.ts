import { memo } from "./cache"
import {
  analyzeTimeframe,
  buildConfluence,
  type ConfluenceResult,
  type TimeframeAnalysis,
} from "./analysis"
import { dropFormingCandle, getLatestPrediction, type MlPrediction } from "./model"
import { loadCandles, loadTimeframeCandles, resampleCandles } from "./store"
import {
  ANALYSIS_TIMEFRAMES,
  GRANULARITY,
  type AnalysisTimeframe,
  type Candle,
} from "./types"

export type PublicTimeframeAnalysis = Omit<TimeframeAnalysis, "series">

export type ChartPoint = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
  ema13: number | null
  ema34: number | null
  ema200: number | null
  rsi: number | null
  atr: number | null
  rvol: number | null
}

export type MarketSnapshot = {
  generatedAt: number
  product: string
  price: number
  livePrice: number | null
  lastCandleTime: number
  timeframe: "1h"
  analysisTimeframes: readonly AnalysisTimeframe[]
  analyses: Record<AnalysisTimeframe, PublicTimeframeAnalysis>
  confluence: ConfluenceResult
  prediction: MlPrediction
  chart: ChartPoint[]
  nextEvents: { label: string; at: number }[]
  disclaimer: string
}

export const ANALYSIS_BARS = 900

function publicAnalysis(a: TimeframeAnalysis): PublicTimeframeAnalysis {
  const { series: _series, ...rest } = a
  return rest
}

function loadClosed1h(): Candle[] {
  return dropFormingCandle(loadCandles("1h"), GRANULARITY["1h"])
}

function loadFrameCandles(tf: AnalysisTimeframe, closed1h?: Candle[]): Candle[] {
  if (tf === "4h") {
    const hourly = closed1h ?? loadClosed1h()
    // The newest 4h bucket is still forming; keep it so the higher-timeframe read is current.
    return resampleCandles(hourly.slice(-(ANALYSIS_BARS * 4 + 200)), 14400).slice(-ANALYSIS_BARS)
  }
  const raw = loadTimeframeCandles(tf, ANALYSIS_BARS + 50)
  return dropFormingCandle(raw, GRANULARITY[tf]).slice(-ANALYSIS_BARS)
}

export function getMarketSnapshot(): MarketSnapshot {
  const sig = memo("snapshot-key", 1000, () => {
    const rows = loadCandles("1h")
    const last = rows.at(-1)
    return `${rows.length}:${last?.time ?? 0}:${last?.close ?? 0}`
  })
  return memo(`snapshot:1h:${sig}`, 30_000, () => buildSnapshot())
}

function buildSnapshot(): MarketSnapshot {
  const closed1h = loadClosed1h()
  if (closed1h.length < 300) {
    throw new Error("Historical database is empty. Run the ingestion script to backfill Coinbase candles.")
  }
  const candlesByFrame: Record<AnalysisTimeframe, Candle[]> = {
    "15m": loadFrameCandles("15m", closed1h),
    "1h": closed1h.slice(-ANALYSIS_BARS),
    "4h": loadFrameCandles("4h", closed1h),
  }
  const full = Object.fromEntries(
    ANALYSIS_TIMEFRAMES.map((tf) => [tf, analyzeTimeframe(tf, candlesByFrame[tf])]),
  ) as Record<AnalysisTimeframe, TimeframeAnalysis>
  const confluence = buildConfluence(full)
  const prediction = getLatestPrediction()

  const a1h = full["1h"]
  const cut = Math.max(0, candlesByFrame["1h"].length - 168)
  const chart: ChartPoint[] = candlesByFrame["1h"].slice(cut).map((c, idx) => {
    const i = cut + idx
    return {
      time: c.time,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      ema13: a1h.series.ema13[i],
      ema34: a1h.series.ema34[i],
      ema200: a1h.series.ema200[i],
      rsi: a1h.series.rsi14[i],
      atr: a1h.series.atr14[i],
      rvol: null,
    }
  })

  // Prefer the freshest stored close (1m → 5m → 1h) as a live price fallback.
  let livePrice: number | null = null
  const nowSec = Math.floor(Date.now() / 1000)
  for (const tf of ["1m", "5m"] as const) {
    const last = loadCandles(tf, 1)[0]
    if (last && nowSec - last.time < 3600) {
      livePrice = last.close
      break
    }
  }
  if (livePrice === null) livePrice = closed1h[closed1h.length - 1].close
  const price = closed1h[closed1h.length - 1].close

  const lastCandle = closed1h[closed1h.length - 1]
  const nextHour = lastCandle.time + 3600

  const analyses = Object.fromEntries(
    ANALYSIS_TIMEFRAMES.map((tf) => [tf, publicAnalysis(full[tf])]),
  ) as Record<AnalysisTimeframe, PublicTimeframeAnalysis>

  return {
    generatedAt: Date.now(),
    product: "BTC-USD",
    price,
    livePrice,
    lastCandleTime: lastCandle.time,
    timeframe: "1h",
    analysisTimeframes: ANALYSIS_TIMEFRAMES,
    analyses,
    confluence,
    prediction,
    chart,
    nextEvents: [
      { label: "Next 1h candle close", at: nextHour },
      { label: `Model horizon (${prediction.horizonBars}h) from ${new Date(prediction.asOf * 1000).toUTCString().slice(5, 22)} UTC`, at: prediction.asOf + prediction.horizonBars * 3600 },
    ],
    disclaimer:
      "Research tooling, not financial advice. Signals are probabilistic and can be wrong; paper trading only.",
  }
}
