import { NextResponse } from "next/server"
import { getMarketSnapshot } from "@/lib/quant/engine"
import { refreshIfStale } from "@/lib/quant/freshness"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    await refreshIfStale()
    const snapshot = getMarketSnapshot()
    return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to build market snapshot"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}
