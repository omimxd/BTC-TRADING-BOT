import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"
import { getDb } from "../lib/db"
import { STORED_TIMEFRAMES, type StoredTimeframe } from "../lib/quant/types"

// Mirrors the default `pnpm quant:ingest` coverage so a fresh deployment opens
// with the same history the local store has.
const SEED_DAYS: Record<StoredTimeframe, number> = {
  "1m": 60,
  "5m": 200,
  "15m": 540,
  "1h": 1900,
}

type Row = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

const outDir = path.join(process.cwd(), "data", "seed")
fs.mkdirSync(outDir, { recursive: true })

const nowSec = Math.floor(Date.now() / 1000)
let totalBytes = 0

for (const tf of STORED_TIMEFRAMES) {
  const cutoff = nowSec - SEED_DAYS[tf] * 86400
  const rows = getDb()
    .prepare(
      `SELECT time, open, high, low, close, volume FROM candles
       WHERE timeframe = ? AND time >= ? ORDER BY time ASC`,
    )
    .all(tf, cutoff) as Row[]

  if (!rows.length) {
    console.log(`[export-seed] ${tf}: no rows in local store — run pnpm quant:ingest first`)
    continue
  }

  const csv = rows
    .map((r) => `${r.time},${r.open},${r.high},${r.low},${r.close},${r.volume}`)
    .join("\n")
  const gz = zlib.gzipSync(csv, { level: 9 })
  const file = path.join(outDir, `${tf}.csv.gz`)
  fs.writeFileSync(file, gz)
  totalBytes += gz.length
  console.log(
    `[export-seed] ${tf}: ${rows.length} bars, ${new Date(rows[0].time * 1000).toISOString().slice(0, 10)} → ` +
      `${new Date(rows[rows.length - 1].time * 1000).toISOString().slice(0, 10)}, ${(gz.length / 1024).toFixed(0)} KB`,
  )
}

console.log(`[export-seed] wrote ${STORED_TIMEFRAMES.length} files to data/seed (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`)
