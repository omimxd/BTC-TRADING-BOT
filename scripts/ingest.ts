import { getDb } from "../lib/db"
import { fetchCandlesPage, sleep } from "../lib/quant/coinbase"
import { runQualityChecks } from "../lib/quant/quality"
import { syncRecentCandles, upsertCandles } from "../lib/quant/store"
import { GRANULARITY, type StoredTimeframe } from "../lib/quant/types"

const DEFAULT_DAYS: Record<StoredTimeframe, number> = {
  "1m": 60,
  "5m": 200,
  "15m": 540,
  "1h": 1900,
}

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {}
  for (const raw of argv) {
    const match = /^--([^=]+)=?(.*)$/.exec(raw)
    if (match) args[match[1]] = match[2] || "true"
  }
  return args
}

async function ingestTimeframe(tf: StoredTimeframe, days: number) {
  const gran = GRANULARITY[tf]
  const pageSpan = gran * 300
  const now = Math.floor(Date.now() / 1000)
  const since = Math.floor((now - days * 86400) / gran) * gran
  const totalPages = Math.ceil((now - since) / pageSpan)
  const db = getDb()
  const runId = Number(
    db
      .prepare("INSERT INTO ingest_runs (timeframe, started_at, note) VALUES (?, ?, ?)")
      .run(tf, Date.now(), `backfill ${days}d from Coinbase`).lastInsertRowid,
  )

  let inserted = 0
  let requested = 0
  let cursor = since
  let page = 0
  console.log(`[ingest] ${tf}: ${days}d, ${totalPages} pages, since ${new Date(since * 1000).toISOString()}`)

  while (cursor < now) {
    const end = Math.min(cursor + pageSpan - 1, now)
    const candles = await fetchCandlesPage(gran, cursor, end)
    requested += candles.length
    inserted += upsertCandles(tf, candles)
    page += 1
    if (page % 20 === 0 || cursor + pageSpan >= now) {
      console.log(
        `[ingest] ${tf}: page ${page}/${totalPages}, bars ${requested}, ${new Date(cursor * 1000).toISOString()}`,
      )
    }
    cursor += pageSpan
    if (cursor < now) await sleep(110)
  }

  // Make sure the newest candles are present after the historical backfill.
  try {
    const recent = await syncRecentCandles(tf)
    inserted += recent
  } catch (error) {
    console.log(`[ingest] ${tf}: recent sync failed (${error instanceof Error ? error.message : error})`)
  }

  db.prepare(
    "UPDATE ingest_runs SET finished_at = ?, requested = ?, inserted = ? WHERE id = ?",
  ).run(Date.now(), requested, inserted, runId)
  console.log(`[ingest] ${tf}: done — ${requested} bars fetched, ${inserted} upserted`)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const tfs = (args.tf?.split(",").filter(Boolean) ?? ["1m", "5m", "15m", "1h"]) as StoredTimeframe[]
  const days = args.days?.split(",").map(Number) ?? []
  const syncOnly = args.sync === "true"

  for (const [i, tf] of tfs.entries()) {
    if (!GRANULARITY[tf]) {
      console.log(`[ingest] skipping unknown timeframe ${tf}`)
      continue
    }
    if (syncOnly) {
      const n = await syncRecentCandles(tf)
      console.log(`[ingest] ${tf}: synced ${n} recent bars`)
    } else {
      await ingestTimeframe(tf, days[i] ?? DEFAULT_DAYS[tf])
    }
  }

  const report = runQualityChecks()
  console.log(
    `[ingest] quality: ${report.overall.status} (${report.overall.score}) — ` +
      report.timeframes
        .map((t) => `${t.timeframe}:${t.bars}bars/${t.missingPct}%missing/${t.status}`)
        .join(", "),
  )
}

main().catch((error) => {
  console.log("[ingest] fatal:", error)
  process.exit(1)
})
