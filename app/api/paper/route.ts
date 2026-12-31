import { NextResponse } from "next/server"
import { refreshIfStale } from "@/lib/quant/freshness"
import { readPaperState, tickPaper } from "@/lib/quant/paper"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    return NextResponse.json({ state: readPaperState() }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read paper account"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}

export async function POST() {
  try {
    await refreshIfStale()
    const result = await tickPaper()
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paper tick failed"
    return NextResponse.json({ error: message }, { status: 503 })
  }
}
