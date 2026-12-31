import { invalidateMemo } from "./cache"
import { fetchCandlesPage, sleep } from "./coinbase"
import { loadCandles, upsertCandles } from "./store"
import { GRANULARITY, STORED_TIMEFRAMES, type StoredTimeframe } from "./types"

// Serverless instances keep SQLite in /tmp, which starts from the bundled seed
// snapshot. Catch up any candles missing since then before serving data.
const MAX_PAGES: Record<StoredTimeframe, number> = { "1m": 4, "5m": 6, "15m": 6, "1h": 6 }
const MIN_REFRESH_MS = 60_000

type FreshnessState = {
  inflight?: Promise<void>
  at?: number
}
const g = globalThis as typeof globalThis & { __quantFreshness?: FreshnessState }
const state = (g.__quantFreshness ??= {})

function isStale(timeframe: StoredTimeframe, nowSec: number): boolean {
  const last = loadCandles(timeframe, 1)[0]
  const gran = GRANULARITY[timeframe]
  // Allow one forming bar before treating the series as stale.
  return !last || nowSec - (last.time + gran) > gran
}

async function catchUp(timeframe: StoredTimeframe, nowSec: number): Promise<number> {
  const gran = GRANULARITY[timeframe]
  const maxPages = MAX_PAGES[timeframe]
  const last = loadCandles(timeframe, 1)[0]?.time
  let cursor = last ? last + gran : Math.max(0, nowSec - gran * 299 * maxPages)
  let upserted = 0

  for (let page = 0; page < maxPages && cursor < nowSec; page += 1) {
    const end = Math.min(cursor + gran * 299, nowSec)
    const candles = await fetchCandlesPage(gran, cursor, end)
    upserted += upsertCandles(timeframe, candles)
    cursor = end + gran
    if (cursor < nowSec) await sleep(110)
  }
  return upserted
}

export async function refreshIfStale(): Promise<void> {
  if (state.inflight) return state.inflight
  const nowSec = Math.floor(Date.now() / 1000)
  if (state.at && Date.now() - state.at < MIN_REFRESH_MS) return
  if (!STORED_TIMEFRAMES.some((tf) => isStale(tf, nowSec))) {
    state.at = Date.now()
    return
  }

  state.inflight = (async () => {
    let changed = false
    for (const tf of STORED_TIMEFRAMES) {
      try {
        const inserted = await catchUp(tf, nowSec)
        if (inserted > 0) changed = true
      } catch (error) {
        console.log(`[freshness] ${tf}: catch-up failed (${error instanceof Error ? error.message : error})`)
      }
    }
    if (changed) invalidateMemo()
    state.at = Date.now()
  })().finally(() => {
    state.inflight = undefined
  })

  return state.inflight
}
