import { getDb } from "@/lib/db"
import { fetchCandlesPage } from "./coinbase"
import {
  GRANULARITY,
  type AnalysisTimeframe,
  type Candle,
  type StoredTimeframe,
} from "./types"

type CandleRow = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export function upsertCandles(timeframe: StoredTimeframe, candles: Candle[]): number {
  if (!candles.length) return 0
  const db = getDb()
  const stmt = db.prepare(
    `INSERT INTO candles (timeframe, time, open, high, low, close, volume)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(timeframe, time) DO UPDATE SET
       open = excluded.open, high = excluded.high, low = excluded.low,
       close = excluded.close, volume = excluded.volume`,
  )
  const insertMany = db.transaction((rows: Candle[]) => {
    let changes = 0
    for (const c of rows) {
      changes += stmt.run(timeframe, c.time, c.open, c.high, c.low, c.close, c.volume).changes
    }
    return changes
  })
  return insertMany(candles)
}

export function loadCandles(timeframe: StoredTimeframe, limit?: number): Candle[] {
  const db = getDb()
  if (limit && limit > 0) {
    const rows = db
      .prepare(
        `SELECT time, open, high, low, close, volume FROM candles
         WHERE timeframe = ? ORDER BY time DESC LIMIT ?`,
      )
      .all(timeframe, limit) as CandleRow[]
    return rows.reverse()
  }
  return db
    .prepare(
      `SELECT time, open, high, low, close, volume FROM candles
       WHERE timeframe = ? ORDER BY time ASC`,
    )
    .all(timeframe) as CandleRow[]
}

export function loadCandlesRange(timeframe: StoredTimeframe, fromSec: number, toSec: number): Candle[] {
  return getDb()
    .prepare(
      `SELECT time, open, high, low, close, volume FROM candles
       WHERE timeframe = ? AND time >= ? AND time <= ? ORDER BY time ASC`,
    )
    .all(timeframe, fromSec, toSec) as CandleRow[]
}

export function countCandles(timeframe: StoredTimeframe): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS n FROM candles WHERE timeframe = ?")
    .get(timeframe) as { n: number }
  return row.n
}

export async function syncRecentCandles(timeframe: StoredTimeframe): Promise<number> {
  const gran = GRANULARITY[timeframe]
  const now = Math.floor(Date.now() / 1000)
  const start = now - gran * 299
  const page = await fetchCandlesPage(gran, start, now)
  // Drop the still-forming candle only when we cannot confirm it is closed by time.
  return upsertCandles(timeframe, page)
}

export function resampleCandles(hourly: Candle[], bucketSeconds: number): Candle[] {
  const buckets = new Map<number, Candle>()
  for (const c of hourly) {
    const key = Math.floor(c.time / bucketSeconds) * bucketSeconds
    const existing = buckets.get(key)
    if (!existing) {
      buckets.set(key, { ...c, time: key })
    } else {
      existing.high = Math.max(existing.high, c.high)
      existing.low = Math.min(existing.low, c.low)
      existing.close = c.close
      existing.volume += c.volume
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time)
}

export function loadTimeframeCandles(tf: AnalysisTimeframe, limit?: number): Candle[] {
  if (tf === "4h") {
    const hourly = loadCandles("1h")
    const resampled = resampleCandles(hourly, 14400)
    return limit ? resampled.slice(-limit) : resampled
  }
  return loadCandles(tf, limit)
}

export function getDbSummary() {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT timeframe, COUNT(*) AS count, MIN(time) AS first, MAX(time) AS last
       FROM candles GROUP BY timeframe`,
    )
    .all() as { timeframe: string; count: number; first: number; last: number }[]
  const runs = db
    .prepare("SELECT * FROM ingest_runs ORDER BY id DESC LIMIT 12")
    .all() as Record<string, unknown>[]
  return { rows, runs, dbPath: process.env.QUANT_DB_PATH ?? "data/quant.db" }
}
