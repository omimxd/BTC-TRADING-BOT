import { NextResponse } from "next/server"
import { refreshIfStale } from "@/lib/quant/freshness"
import { getLatestPrediction, getModelMeta } from "@/lib/quant/model"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    await refreshIfStale()
    const prediction = getLatestPrediction()
    const meta = getModelMeta()
    return NextResponse.json(
      {
        product: "BTC-USD",
        prediction,
        model: meta,
      },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to compute prediction"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}
