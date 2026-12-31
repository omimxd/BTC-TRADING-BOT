import { NextResponse } from "next/server"
import { invalidateMemo } from "@/lib/quant/cache"
import { runQualityChecks } from "@/lib/quant/quality"
import { syncRecentCandles } from "@/lib/quant/store"
import { STORED_TIMEFRAMES } from "@/lib/quant/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST() {
  const results: Record<string, { upserted?: number; error?: string }> = {}
  for (const tf of STORED_TIMEFRAMES) {
    try {
      results[tf] = { upserted: await syncRecentCandles(tf) }
    } catch (error) {
      results[tf] = { error: error instanceof Error ? error.message : "sync failed" }
    }
  }
  let quality: { score: number; status: string } | null = null
  try {
    const report = runQualityChecks()
    quality = report.overall
  } catch {
    quality = null
  }
  invalidateMemo()
  const anySuccess = Object.values(results).some((r) => !r.error)
  return NextResponse.json(
    { syncedAt: Date.now(), results, quality },
    { status: anySuccess ? 200 : 502, headers: { "Cache-Control": "no-store" } },
  )
}
