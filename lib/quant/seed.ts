import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"
import type Database from "better-sqlite3"
import { STORED_TIMEFRAMES, type Candle, type StoredTimeframe } from "./types"

// Bundled snapshot of the candle history (regenerate with `pnpm quant:seed`).
// Serverless instances start with an empty /tmp SQLite file, so the first
// request seeds the store from this snapshot instead of failing on empty history.
const SEED_DIR = path.join(process.cwd(), "data", "seed")
const MIN_HISTORY_BARS = 300

function readSeed(timeframe: StoredTimeframe): Candle[] | null {
  const file = path.join(SEED_DIR, `${timeframe}.csv.gz`)
  if (!fs.existsSync(file)) return null
  const csv = zlib.gunzipSync(fs.readFileSync(file)).toString("utf8")
  const candles: Candle[] = []
  for (const line of csv.split("\n")) {
    if (!line) continue
    const parts = line.split(",").map(Number)
    if (parts.length !== 6 || !parts.every(Number.isFinite)) continue
    const [time, open, high, low, close, volume] = parts
    candles.push({ time, open, high, low, close, volume })
  }
  return candles
}

export function seedDatabaseIfEmpty(db: Database.Database): void {
  try {
    const { n } = db
      .prepare("SELECT COUNT(*) AS n FROM candles WHERE timeframe = '1h'")
      .get() as { n: number }
    if (n >= MIN_HISTORY_BARS) return

    const insert = db.prepare(
      `INSERT INTO candles (timeframe, time, open, high, low, close, volume)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(timeframe, time) DO NOTHING`,
    )
    let totalBars = 0
    const summary: string[] = []

    for (const tf of STORED_TIMEFRAMES) {
      let candles: Candle[] | null
      try {
        candles = readSeed(tf)
      } catch (error) {
        console.log(`[seed] ${tf}: unreadable seed file (${error instanceof Error ? error.message : error})`)
        continue
      }
      if (!candles?.length) continue

      const insertMany = db.transaction((rows: Candle[]) => {
        for (const c of rows) insert.run(tf, c.time, c.open, c.high, c.low, c.close, c.volume)
      })
      insertMany(candles)
      totalBars += candles.length
      summary.push(`${tf}:${candles.length}`)
    }

    if (!totalBars) return

    const now = Date.now()
    db.prepare(
      `INSERT INTO ingest_runs (timeframe, started_at, finished_at, requested, inserted, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run("seed", now, now, totalBars, totalBars, `auto-seeded from bundled snapshot (${summary.join(", ")})`)
    console.log(`[seed] loaded bundled snapshot into empty store — ${summary.join(", ")}`)
  } catch (error) {
    // Seeding is best-effort: the store stays empty and the engine reports the
    // same "run the ingestion script" error it did before.
    console.log(`[seed] failed (${error instanceof Error ? error.message : error})`)
  }
}
