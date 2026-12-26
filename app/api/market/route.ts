import { NextResponse, type NextRequest } from "next/server"
import { getMarketSnapshot, TIMEFRAMES, type Timeframe } from "@/lib/market"

export const dynamic = "force-dynamic"

const NO_STORE = { "Cache-Control": "no-store" }

export async function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get("timeframe")
  const timeframe: Timeframe = TIMEFRAMES.includes(requested as Timeframe) ? (requested as Timeframe) : "5m"

  try {
    const snapshot = await getMarketSnapshot(timeframe)
    return NextResponse.json(snapshot, { headers: NO_STORE })
  } catch (error) {
    console.log("[v0] market snapshot request failed:", error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Market data unavailable" },
      { status: 502, headers: NO_STORE },
    )
  }
}
