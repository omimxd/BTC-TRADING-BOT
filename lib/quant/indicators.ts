import type { Candle } from "./types"

export type Nullable = number | null

export const INDICATOR_PERIODS = {
  emaFast: 13,
  emaMid: 34,
  emaSlow: 200,
  rsi: 14,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  atr: 14,
  rvol: 20,
} as const

export function ema(values: number[], period: number): Nullable[] {
  const out: Nullable[] = new Array(values.length).fill(null)
  if (values.length < period) return out
  const k = 2 / (period + 1)
  let seed = 0
  for (let i = 0; i < period; i += 1) seed += values[i]
  let prev = seed / period
  out[period - 1] = prev
  for (let i = period; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k)
    out[i] = prev
  }
  return out
}

export function sma(values: number[], period: number): Nullable[] {
  const out: Nullable[] = new Array(values.length).fill(null)
  if (values.length < period) return out
  let sum = 0
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

export function rsi(closes: number[], period = INDICATOR_PERIODS.rsi): Nullable[] {
  const out: Nullable[] = new Array(closes.length).fill(null)
  if (closes.length <= period) return out
  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i += 1) {
    const delta = closes[i] - closes[i - 1]
    if (delta >= 0) gain += delta
    else loss -= delta
  }
  let avgGain = gain / period
  let avgLoss = loss / period
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  for (let i = period + 1; i < closes.length; i += 1) {
    const delta = closes[i] - closes[i - 1]
    avgGain = (avgGain * (period - 1) + Math.max(delta, 0)) / period
    avgLoss = (avgLoss * (period - 1) + Math.max(-delta, 0)) / period
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  }
  return out
}

export function macd(
  closes: number[],
  fast = INDICATOR_PERIODS.macdFast,
  slow = INDICATOR_PERIODS.macdSlow,
  signalPeriod = INDICATOR_PERIODS.macdSignal,
) {
  const emaFast = ema(closes, fast)
  const emaSlow = ema(closes, slow)
  const line: Nullable[] = closes.map((_, i) =>
    emaFast[i] === null || emaSlow[i] === null ? null : (emaFast[i] as number) - (emaSlow[i] as number),
  )
  const firstValid = line.findIndex((v) => v !== null)
  const signal: Nullable[] = new Array(closes.length).fill(null)
  if (firstValid !== -1) {
    const compact = ema(
      line.slice(firstValid) as number[],
      signalPeriod,
    )
    for (let i = 0; i < compact.length; i += 1) signal[firstValid + i] = compact[i]
  }
  const histogram: Nullable[] = line.map((v, i) =>
    v === null || signal[i] === null ? null : v - (signal[i] as number),
  )
  return { line, signal, histogram }
}

export function trueRange(candles: Candle[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low
    const prevClose = candles[i - 1].close
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose))
  })
}

export function atr(candles: Candle[], period = INDICATOR_PERIODS.atr): Nullable[] {
  const out: Nullable[] = new Array(candles.length).fill(null)
  if (candles.length < period) return out
  const tr = trueRange(candles)
  let sum = 0
  for (let i = 0; i < period; i += 1) sum += tr[i]
  let prev = sum / period
  out[period - 1] = prev
  for (let i = period; i < candles.length; i += 1) {
    prev = (prev * (period - 1) + tr[i]) / period
    out[i] = prev
  }
  return out
}

/** Volume on bar i relative to the average of the prior `period` bars (current bar excluded). */
export function rvol(candles: Candle[], period = INDICATOR_PERIODS.rvol): Nullable[] {
  const out: Nullable[] = new Array(candles.length).fill(null)
  let sum = 0
  for (let i = 0; i < candles.length; i += 1) {
    if (i > period) sum -= candles[i - period - 1].volume
    if (i >= period) {
      const avg = sum / period
      out[i] = avg > 0 ? candles[i].volume / avg : null
    }
    sum += candles[i].volume
  }
  return out
}

export type IndicatorSeries = {
  closes: number[]
  ema13: Nullable[]
  ema34: Nullable[]
  ema200: Nullable[]
  rsi14: Nullable[]
  macdLine: Nullable[]
  macdSignal: Nullable[]
  macdHist: Nullable[]
  atr14: Nullable[]
  rvol20: Nullable[]
}

export function computeSeries(candles: Candle[]): IndicatorSeries {
  const closes = candles.map((c) => c.close)
  const m = macd(closes)
  return {
    closes,
    ema13: ema(closes, INDICATOR_PERIODS.emaFast),
    ema34: ema(closes, INDICATOR_PERIODS.emaMid),
    ema200: ema(closes, INDICATOR_PERIODS.emaSlow),
    rsi14: rsi(closes, INDICATOR_PERIODS.rsi),
    macdLine: m.line,
    macdSignal: m.signal,
    macdHist: m.histogram,
    atr14: atr(candles, INDICATOR_PERIODS.atr),
    rvol20: rvol(candles, INDICATOR_PERIODS.rvol),
  }
}

/* ---------------------------------- Volume Profile ---------------------------------- */

export type VolumeProfileBin = {
  low: number
  high: number
  volume: number
  inValueArea: boolean
}

export type VolumeProfile = {
  lookback: number
  bins: VolumeProfileBin[]
  poc: number
  vah: number
  val: number
  totalVolume: number
  valueAreaVolume: number
}

export function volumeProfile(
  candles: Candle[],
  options: { lookback?: number; bins?: number; valueAreaPct?: number } = {},
): VolumeProfile | null {
  const { lookback = 96, bins = 48, valueAreaPct = 0.7 } = options
  const window = candles.slice(-lookback)
  if (window.length < 5) return null
  let min = Infinity
  let max = -Infinity
  for (const c of window) {
    if (c.low < min) min = c.low
    if (c.high > max) max = c.high
  }
  if (!(max > min)) return null
  const step = (max - min) / bins
  const volumes = new Array<number>(bins).fill(0)
  for (const c of window) {
    const typical = (c.high + c.low + c.close) / 3
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((typical - min) / step)))
    volumes[idx] += c.volume
  }
  const totalVolume = volumes.reduce((a, b) => a + b, 0)
  if (totalVolume <= 0) return null
  const pocIdx = volumes.indexOf(Math.max(...volumes))
  const inVA = new Array<boolean>(bins).fill(false)
  let lo = pocIdx
  let hi = pocIdx
  let acc = volumes[pocIdx]
  inVA[pocIdx] = true
  while (acc < totalVolume * valueAreaPct && (lo > 0 || hi < bins - 1)) {
    const below = lo > 0 ? volumes[lo - 1] : -1
    const above = hi < bins - 1 ? volumes[hi + 1] : -1
    if (above >= below) {
      hi += 1
      acc += volumes[hi]
      inVA[hi] = true
    } else {
      lo -= 1
      acc += volumes[lo]
      inVA[lo] = true
    }
  }
  return {
    lookback: window.length,
    bins: volumes.map((volume, i) => ({
      low: min + i * step,
      high: min + (i + 1) * step,
      volume,
      inValueArea: inVA[i],
    })),
    poc: min + (pocIdx + 0.5) * step,
    vah: min + (hi + 1) * step,
    val: min + lo * step,
    totalVolume,
    valueAreaVolume: acc,
  }
}

/* ------------------------------------ Swings ------------------------------------ */

export type Swing = { index: number; time: number; price: number }

export function findSwings(candles: Candle[], left = 2, right = 2) {
  const highs: Swing[] = []
  const lows: Swing[] = []
  for (let i = left; i < candles.length - right; i += 1) {
    const c = candles[i]
    let isHigh = true
    let isLow = true
    for (let j = i - left; j <= i + right; j += 1) {
      if (j === i) continue
      if (candles[j].high >= c.high) isHigh = false
      if (candles[j].low <= c.low) isLow = false
      if (!isHigh && !isLow) break
    }
    if (isHigh) highs.push({ index: i, time: c.time, price: c.high })
    if (isLow) lows.push({ index: i, time: c.time, price: c.low })
  }
  return { highs, lows }
}

/* ---------------------------------- Liquidity ---------------------------------- */

export type LiquidityPool = {
  side: "high" | "low"
  price: number
  touches: number
  firstTime: number
  lastTime: number
  swept: boolean
  sweptAt: number | null
  reclaimed: boolean
  distancePct: number
}

/**
 * Clusters swing highs/lows that sit within `tolerancePct` of each other into liquidity pools
 * (equal highs / equal lows). A pool is "swept" once a later wick trades through it, and
 * "reclaimed" when the candle closes back on the original side of the level.
 */
export function detectLiquidity(
  candles: Candle[],
  options: { tolerancePct?: number; sweepBufferPct?: number; lookback?: number } = {},
): LiquidityPool[] {
  const { tolerancePct = 0.0025, sweepBufferPct = 0.0005, lookback = 220 } = options
  const startIdx = Math.max(0, candles.length - lookback)
  const slice = candles.slice(startIdx)
  const { highs, lows } = findSwings(slice, 2, 2)
  const lastPrice = slice[slice.length - 1].close
  const pools: LiquidityPool[] = []

  const build = (swings: Swing[], side: "high" | "low") => {
    const sorted = [...swings].sort((a, b) => a.price - b.price)
    let cluster: Swing[] = []
    const flush = () => {
      if (!cluster.length) return
      const avg = cluster.reduce((s, x) => s + x.price, 0) / cluster.length
      if (Math.abs(avg - lastPrice) / lastPrice <= 0.08) {
        const lastTouchIdx = Math.max(...cluster.map((c) => c.index))
        const buffer = avg * sweepBufferPct
        let swept = false
        let sweptAt: number | null = null
        let reclaimed = false
        for (let j = lastTouchIdx + 1; j < slice.length; j += 1) {
          const c = slice[j]
          if (side === "high" && c.high > avg + buffer) {
            swept = true
            sweptAt = c.time
            if (c.close < avg) reclaimed = true
          }
          if (side === "low" && c.low < avg - buffer) {
            swept = true
            sweptAt = c.time
            if (c.close > avg) reclaimed = true
          }
        }
        pools.push({
          side,
          price: avg,
          touches: cluster.length,
          firstTime: slice[cluster[0].index].time,
          lastTime: slice[lastTouchIdx].time,
          swept,
          sweptAt,
          reclaimed,
          distancePct: ((avg - lastPrice) / lastPrice) * 100,
        })
      }
      cluster = []
    }
    for (const swing of sorted) {
      if (!cluster.length) {
        cluster = [swing]
        continue
      }
      const mean = cluster.reduce((s, x) => s + x.price, 0) / cluster.length
      if (Math.abs(swing.price - mean) / mean <= tolerancePct) cluster.push(swing)
      else {
        flush()
        cluster = [swing]
      }
    }
    flush()
  }

  build(highs, "high")
  build(lows, "low")
  return pools.sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
}

/* ------------------------------------- FVG / iFVG ------------------------------------- */

export type FvgState = "open" | "tested" | "filled" | "inverted" | "invalidated"

export type FairValueGap = {
  id: string
  direction: "bullish" | "bearish"
  originDirection: "bullish" | "bearish"
  formedAt: number
  top: number
  bottom: number
  size: number
  sizeAtr: number
  state: FvgState
  /** For inverted gaps: the polarity the zone now acts with. */
  activeDirection: "bullish" | "bearish"
  /** % distance from current price to the nearest zone edge (positive = zone above price). */
  distancePct: number
  testedCount: number
}

/**
 * Three-candle fair value gaps (imbalance between candle i-2 and candle i).
 * A gap that price closes through flips polarity and becomes an inverse FVG (iFVG):
 * a failed bullish gap turns into resistance, a reclaimed bearish gap turns into support.
 */
export function detectFvgs(
  candles: Candle[],
  atrSeries: Nullable[],
  options: { lookback?: number; minAtr?: number; maxGaps?: number } = {},
): FairValueGap[] {
  const { lookback = 320, minAtr = 0.12, maxGaps = 40 } = options
  const n = candles.length
  if (n < 4) return []
  const start = Math.max(2, n - lookback)
  const price = candles[n - 1].close
  const gaps: FairValueGap[] = []

  for (let i = start; i < n; i += 1) {
    const a = candles[i - 2]
    const c = candles[i]
    let direction: "bullish" | "bearish" | null = null
    let top = 0
    let bottom = 0
    if (c.low > a.high) {
      direction = "bullish"
      bottom = a.high
      top = c.low
    } else if (c.high < a.low) {
      direction = "bearish"
      bottom = c.high
      top = a.low
    }
    if (!direction) continue
    const size = top - bottom
    const atrValue = atrSeries[i] ?? null
    const sizeAtr = atrValue && atrValue > 0 ? size / atrValue : 0
    if (sizeAtr < minAtr) continue

    let entered = false
    let filled = false
    let inverted = false
    let invalidated = false
    let testedCount = 0
    for (let j = i + 1; j < n; j += 1) {
      const bar = candles[j]
      if (direction === "bullish") {
        if (bar.low <= top) {
          entered = true
          testedCount += 1
        }
        if (bar.low <= bottom) filled = true
        if (bar.close < bottom) inverted = true
        if (inverted && bar.close > top) {
          invalidated = true
          break
        }
      } else {
        if (bar.high >= bottom) {
          entered = true
          testedCount += 1
        }
        if (bar.high >= top) filled = true
        if (bar.close > top) inverted = true
        if (inverted && bar.close < bottom) {
          invalidated = true
          break
        }
      }
    }
    if (invalidated) continue

    const state: FvgState = inverted ? "inverted" : filled ? "filled" : entered ? "tested" : "open"
    const activeDirection = inverted ? (direction === "bullish" ? "bearish" : "bullish") : direction
    const nearestEdge = price < bottom ? bottom : price > top ? top : (bottom + top) / 2
    const distancePct = state === "inverted" ? ((nearestEdge - price) / price) * 100 : ((bottom + top) / 2 - price) / price * 100

    gaps.push({
      id: `${direction[0]}-${candles[i - 2].time}`,
      direction,
      originDirection: direction,
      formedAt: candles[i].time,
      top,
      bottom,
      size,
      sizeAtr: Math.round(sizeAtr * 100) / 100,
      state,
      activeDirection,
      distancePct,
      testedCount,
    })
  }

  // Keep the most useful zones: active (open/tested), inverted, and recent filled ones.
  const active = gaps.filter((g) => g.state === "open" || g.state === "tested" || g.state === "inverted")
  const byRelevance = (a: FairValueGap, b: FairValueGap) => {
    const rank = (g: FairValueGap) => (g.state === "inverted" ? 0 : g.state === "tested" ? 1 : g.state === "open" ? 2 : 3)
    const ra = rank(a)
    const rb = rank(b)
    if (ra !== rb) return ra - rb
    return b.formedAt - a.formedAt
  }
  return active.sort(byRelevance).slice(0, maxGaps)
}

export function fvgSummary(gaps: FairValueGap[]) {
  const nearest = (dir: "bullish" | "bearish") =>
    gaps
      .filter((g) => g.activeDirection === dir && (g.state === "open" || g.state === "tested" || g.state === "inverted"))
      .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))[0] ?? null
  return {
    nearestSupport: nearest("bullish"),
    nearestResistance: nearest("bearish"),
    openCount: gaps.filter((g) => g.state === "open").length,
    testedCount: gaps.filter((g) => g.state === "tested").length,
    invertedCount: gaps.filter((g) => g.state === "inverted").length,
  }
}
