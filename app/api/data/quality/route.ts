import { NextResponse } from "next/server"
import { refreshIfStale } from "@/lib/quant/freshness"
import { getLatestQualityReport, runQualityChecks } from "@/lib/quant/quality"
import { getDbSummary } from "@/lib/quant/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    await refreshIfStale()
    const report = getLatestQualityReport() ?? runQualityChecks()
    return NextResponse.json(
      { report, database: getDbSummary() },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read data quality"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}

export async function POST() {
  try {
    await refreshIfStale()
    const report = runQualityChecks()
    return NextResponse.json({ report, database: getDbSummary() }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to run data quality checks"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}
