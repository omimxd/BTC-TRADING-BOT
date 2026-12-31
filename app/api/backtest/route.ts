import { NextResponse } from "next/server"
import {
  DEFAULT_BACKTEST_CONFIG,
  getSavedBacktestReport,
  runBacktests,
  saveBacktestReport,
  type BacktestConfig,
} from "@/lib/quant/backtest"
import { refreshIfStale } from "@/lib/quant/freshness"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NUMERIC_LIMITS: Record<keyof BacktestConfig, [number, number]> = {
  startingEquity: [100, 1_000_000],
  riskPct: [0.001, 0.05],
  feeRate: [0, 0.005],
  slippage: [0, 0.002],
  stopAtr: [0.5, 5],
  targetAtr: [0.5, 8],
  timeStopBars: [4, 240],
  minRuleScore: [10, 48],
  minScoreDiff: [0, 48],
  mlThreshold: [0.34, 0.9],
  maxNotionalX: [0.1, 3],
  cooldownBars: [0, 48],
}

function parseConfig(body: unknown): Partial<BacktestConfig> {
  if (!body || typeof body !== "object") return {}
  const input = body as Record<string, unknown>
  const out: Partial<BacktestConfig> = {}
  for (const key of Object.keys(NUMERIC_LIMITS) as (keyof BacktestConfig)[]) {
    const value = input[key]
    if (typeof value !== "number" || !Number.isFinite(value)) continue
    const [min, max] = NUMERIC_LIMITS[key]
    out[key] = Math.min(max, Math.max(min, value))
  }
  return out
}

export async function GET() {
  try {
    await refreshIfStale()
    const saved = getSavedBacktestReport()
    if (saved) return NextResponse.json(saved, { headers: { "Cache-Control": "no-store" } })
    const report = runBacktests()
    saveBacktestReport(report)
    return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backtest failed"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown = null
    try {
      body = await request.json()
    } catch {
      body = null
    }
    const overrides = parseConfig(body)
    await refreshIfStale()
    void DEFAULT_BACKTEST_CONFIG
    const report = runBacktests(overrides)
    saveBacktestReport(report)
    return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backtest failed"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}
