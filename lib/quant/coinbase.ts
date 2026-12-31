import type { Candle } from "./types"

export const COINBASE_API = "https://api.exchange.coinbase.com"
export const PRODUCT_ID = "BTC-USD"

type RawCandle = [time: number, low: number, high: number, open: number, close: number, volume: number]

export type CoinbaseStats = {
  open: string
  high: string
  low: string
  last: string
  volume: string
}

export type FetchOptions = { retries?: number; timeoutMs?: number }

async function request<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { retries = 3, timeoutMs = 12000 } = options
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(`${COINBASE_API}${path}`, {
        cache: "no-store",
        headers: { Accept: "application/json", "User-Agent": "signal-quant-engine/1.0" },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (response.status === 429 || response.status >= 500) {
        throw Object.assign(new Error(`Coinbase ${response.status}`), { retryable: true })
      }
      if (!response.ok) {
        throw new Error(`Coinbase request failed: ${response.status} ${path}`)
      }
      return (await response.json()) as T
    } catch (error) {
      lastError = error
      const retryable =
        (error as { retryable?: boolean }).retryable ||
        (error instanceof Error && /timeout|fetch failed|aborted/i.test(error.message))
      if (attempt === retries || !retryable) break
      await sleep(350 * 2 ** attempt)
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Coinbase request failed")
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function fetchCandlesPage(
  granularity: number,
  startSec: number,
  endSec: number,
  options?: FetchOptions,
): Promise<Candle[]> {
  const start = new Date(startSec * 1000).toISOString()
  const end = new Date(endSec * 1000).toISOString()
  const raw = await request<RawCandle[]>(
    `/products/${PRODUCT_ID}/candles?granularity=${granularity}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
    options,
  )
  if (!Array.isArray(raw)) return []
  return raw
    .map(([time, low, high, open, close, volume]) => ({ time, open, high, low, close, volume }))
    .filter((c) => [c.time, c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite))
    .sort((a, b) => a.time - b.time)
}

export async function fetchStats(options?: FetchOptions): Promise<CoinbaseStats> {
  return request<CoinbaseStats>(`/products/${PRODUCT_ID}/stats`, options)
}

export async function fetchTickerPrice(options?: FetchOptions): Promise<number> {
  const stats = await fetchStats(options)
  const price = Number(stats.last)
  if (!Number.isFinite(price)) throw new Error("Invalid ticker price from Coinbase")
  return price
}
