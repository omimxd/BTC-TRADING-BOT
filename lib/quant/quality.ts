import { getDb } from "@/lib/db"
import { loadCandles } from "./store"
import { GRANULARITY, STORED_TIMEFRAMES, type StoredTimeframe } from "./types"

export type QualityIssue = {
  level: "warn" | "error"
  code: string
  detail: string
}

export type TimeframeQuality = {
  timeframe: StoredTimeframe
  bars: number
  firstTime: number
  lastTime: number
  expectedBars: number
  missingBars: number
  missingPct: number
  gapCount: number
  largestGaps: { afterTime: number; bars: number }[]
  ohlcViolations: number
  zeroVolumeBars: number
  extremeMoves: { time: number; pct: number }[]
  stalenessMinutes: number
  score: number
  status: "ok" | "warn" | "fail"
  issues: QualityIssue[]
}

export type QualityReport = {
  generatedAt: number
  overall: { score: number; status: "ok" | "warn" | "fail" }
  timeframes: TimeframeQuality[]
}

export function checkTimeframe(timeframe: StoredTimeframe): TimeframeQuality {
  const candles = loadCandles(timeframe)
  const gran = GRANULARITY[timeframe]
  const issues: QualityIssue[] = []
  const n = candles.length
  if (n === 0) {
    return {
      timeframe,
      bars: 0,
      firstTime: 0,
      lastTime: 0,
      expectedBars: 0,
      missingBars: 0,
      missingPct: 0,
      gapCount: 0,
      largestGaps: [],
      ohlcViolations: 0,
      zeroVolumeBars: 0,
      extremeMoves: [],
      stalenessMinutes: 0,
      score: 0,
      status: "fail",
      issues: [{ level: "error", code: "EMPTY", detail: "No candles stored for this timeframe" }],
    }
  }

  const firstTime = candles[0].time
  const lastTime = candles[n - 1].time
  const expectedBars = Math.floor((lastTime - firstTime) / gran) + 1
  const gaps: { afterTime: number; bars: number }[] = []
  let missingBars = 0
  let ohlcViolations = 0
  let zeroVolumeBars = 0
  const extremeMoves: { time: number; pct: number }[] = []

  for (let i = 0; i < n; i += 1) {
    const c = candles[i]
    const tolerance = c.close * 1e-6
    if (
      c.high < Math.max(c.open, c.close) - tolerance ||
      c.low > Math.min(c.open, c.close) + tolerance ||
      c.high < c.low ||
      c.open <= 0 ||
      c.close <= 0
    ) {
      ohlcViolations += 1
    }
    if (c.volume <= 0) zeroVolumeBars += 1
    if (i > 0) {
      const prev = candles[i - 1]
      const diff = c.time - prev.time
      if (diff > gran) {
        const missing = Math.round(diff / gran) - 1
        missingBars += missing
        gaps.push({ afterTime: prev.time, bars: missing })
      }
      if (prev.close > 0) {
        const pct = ((c.close - prev.close) / prev.close) * 100
        if (Math.abs(pct) >= 15) extremeMoves.push({ time: c.time, pct: Math.round(pct * 100) / 100 })
      }
    }
  }

  const missingPct = expectedBars > 0 ? (missingBars / expectedBars) * 100 : 0
  const largestGaps = [...gaps].sort((a, b) => b.bars - a.bars).slice(0, 5)
  const stalenessMinutes = Math.max(0, (Date.now() / 1000 - lastTime - gran) / 60)

  let score = 100
  if (missingPct > 0.5) {
    score -= Math.min(30, missingPct * 3)
    issues.push({
      level: missingPct > 5 ? "error" : "warn",
      code: "GAPS",
      detail: `${missingBars} missing bars (${missingPct.toFixed(2)}% of expected range)`,
    })
  }
  if (ohlcViolations > 0) {
    score -= Math.min(25, ohlcViolations * 2)
    issues.push({ level: "error", code: "OHLC", detail: `${ohlcViolations} candles violate OHLC invariants` })
  }
  if (zeroVolumeBars > 0) {
    const pct = (zeroVolumeBars / n) * 100
    score -= Math.min(10, pct / 2)
    issues.push({ level: "warn", code: "ZERO_VOLUME", detail: `${zeroVolumeBars} bars with zero volume` })
  }
  if (extremeMoves.length > 0) {
    score -= Math.min(10, extremeMoves.length)
    issues.push({
      level: "warn",
      code: "EXTREME_MOVE",
      detail: `${extremeMoves.length} single-bar moves over 15%`,
    })
  }
  const staleThresholdMinutes = timeframe === "1h" ? 180 : 30
  if (stalenessMinutes > staleThresholdMinutes) {
    score -= 15
    issues.push({
      level: "warn",
      code: "STALE",
      detail: `Latest bar is ${Math.round(stalenessMinutes)} minutes old`,
    })
  }
  score = Math.max(0, Math.round(score))
  const status: TimeframeQuality["status"] = issues.some((i) => i.level === "error")
    ? "fail"
    : score < 95
      ? "warn"
      : "ok"

  return {
    timeframe,
    bars: n,
    firstTime,
    lastTime,
    expectedBars,
    missingBars,
    missingPct: Math.round(missingPct * 1000) / 1000,
    gapCount: gaps.length,
    largestGaps,
    ohlcViolations,
    zeroVolumeBars,
    extremeMoves: extremeMoves.slice(-5),
    stalenessMinutes: Math.round(stalenessMinutes * 10) / 10,
    score,
    status,
    issues,
  }
}

export function runQualityChecks(): QualityReport {
  const timeframes = STORED_TIMEFRAMES.map((tf) => checkTimeframe(tf))
  const scored = timeframes.filter((t) => t.bars > 0)
  const overallScore = scored.length
    ? Math.round(scored.reduce((sum, t) => sum + t.score, 0) / scored.length)
    : 0
  const overallStatus: QualityReport["overall"]["status"] = timeframes.some((t) => t.status === "fail")
    ? "fail"
    : overallScore < 95
      ? "warn"
      : "ok"
  const report: QualityReport = {
    generatedAt: Date.now(),
    overall: { score: overallScore, status: overallStatus },
    timeframes,
  }
  getDb()
    .prepare("INSERT INTO quality_reports (created_at, payload) VALUES (?, ?)")
    .run(report.generatedAt, JSON.stringify(report))
  return report
}

export function getLatestQualityReport(): QualityReport | null {
  const row = getDb()
    .prepare("SELECT payload FROM quality_reports ORDER BY id DESC LIMIT 1")
    .get() as { payload: string } | undefined
  if (!row) return null
  try {
    return JSON.parse(row.payload) as QualityReport
  } catch {
    return null
  }
}
