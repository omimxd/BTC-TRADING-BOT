export type Candle = {
  time: number // epoch seconds, open time
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export const STORED_TIMEFRAMES = ["1m", "5m", "15m", "1h"] as const
export type StoredTimeframe = (typeof STORED_TIMEFRAMES)[number]

export const GRANULARITY: Record<StoredTimeframe, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
}

export const ANALYSIS_TIMEFRAMES = ["15m", "1h", "4h"] as const
export type AnalysisTimeframe = (typeof ANALYSIS_TIMEFRAMES)[number]

export function timeframeSeconds(tf: AnalysisTimeframe): number {
  return tf === "15m" ? 900 : tf === "1h" ? 3600 : 14400
}

export type Direction = "long" | "short" | "neutral"
