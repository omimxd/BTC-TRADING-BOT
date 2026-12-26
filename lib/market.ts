export const TIMEFRAMES = ["1m", "5m", "15m"] as const
export type Timeframe = (typeof TIMEFRAMES)[number]
export type SignalDirection = "up" | "down" | "neutral"

const GRANULARITY: Record<Timeframe, number> = { "1m": 60, "5m": 300, "15m": 900 }
const CHART_POINTS: Record<Timeframe, number> = { "1m": 60, "5m": 48, "15m": 48 }
const HISTORY_LIMIT = 200
const MIN_CANDLES = 40
const COINBASE_API = "https://api.exchange.coinbase.com"
const PRODUCT_ID = "BTC-USD"

type RawCandle = [time: number, low: number, high: number, open: number, close: number, volume: number]

type CoinbaseStats = {
  open: string
  high: string
  low: string
  last: string
  volume: string
}

export type MarketIndicator = {
  name: string
  value: string
  detail: string
  meter: number
}

export type SignalEvent = {
  kind: SignalDirection
  title: string
  detail: string
  time: number
}

export type MarketSnapshot = {
  source: string
  updatedAt: number
  price: number
  change24hAbs: number
  change24hPct: number
  high24h: number
  low24h: number
  rangePosition: number
  volumeBtc: number
  volumeNotionalUsd: number
  timeframe: Timeframe
  intervalChangeAbs: number
  intervalChangePct: number
  chart: { time: number; price: number }[]
  indicators: MarketIndicator[]
  signal: { direction: SignalDirection; strength: string; confidence: number; score: number; maxScore: number }
  sentiment: { score: number; label: string }
  activity: SignalEvent[]
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function emaSeries(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(Number.NaN)
  if (values.length < period) return out
  const k = 2 / (period + 1)
  let seed = 0
  for (let i = 0; i < period; i += 1) seed += values[i]
  out[period - 1] = seed / period
  for (let i = period; i < values.length; i += 1) out[i] = values[i] * k + out[i - 1] * (1 - k)
  return out
}

function rsiSeries(values: number[], period = 14): number[] {
  const out = new Array<number>(values.length).fill(Number.NaN)
  if (values.length <= period) return out
  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i += 1) {
    const delta = values[i] - values[i - 1]
    if (delta >= 0) gain += delta
    else loss -= delta
  }
  let avgGain = gain / period
  let avgLoss = loss / period
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  for (let i = period + 1; i < values.length; i += 1) {
    const delta = values[i] - values[i - 1]
    avgGain = (avgGain * (period - 1) + Math.max(delta, 0)) / period
    avgLoss = (avgLoss * (period - 1) + Math.max(-delta, 0)) / period
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)
  }
  return out
}

function macdSeries(values: number[]) {
  const fast = emaSeries(values, 12)
  const slow = emaSeries(values, 26)
  const line = values.map((_, i) => (Number.isNaN(fast[i]) || Number.isNaN(slow[i]) ? Number.NaN : fast[i] - slow[i]))
  const firstValid = line.findIndex((value) => !Number.isNaN(value))
  const signal = new Array<number>(values.length).fill(Number.NaN)
  if (firstValid === -1) return { line, signal, histogram: line }
  const compactSignal = emaSeries(line.slice(firstValid), 9)
  for (let i = 0; i < compactSignal.length; i += 1) signal[firstValid + i] = compactSignal[i]
  const histogram = line.map((value, i) =>
    Number.isNaN(value) || Number.isNaN(signal[i]) ? Number.NaN : value - signal[i],
  )
  return { line, signal, histogram }
}

function directionFromScore(score: number): SignalDirection {
  if (score >= 1) return "up"
  if (score <= -1) return "down"
  return "neutral"
}

function strengthFromScore(score: number) {
  const magnitude = Math.abs(score)
  if (magnitude >= 3) return "Strong"
  if (magnitude === 2) return "Moderate"
  if (magnitude === 1) return "Weak"
  return "Balanced"
}

function sentimentLabel(score: number) {
  if (score >= 65) return "Bullish"
  if (score >= 55) return "Mildly bullish"
  if (score > 45) return "Neutral"
  if (score > 35) return "Mildly bearish"
  return "Bearish"
}

function rsiZone(rsi: number) {
  if (rsi >= 70) return "Overbought"
  if (rsi >= 55) return "Bullish momentum"
  if (rsi > 45) return "Neutral zone"
  if (rsi > 30) return "Bearish momentum"
  return "Oversold"
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${COINBASE_API}${path}`, {
    cache: "no-store",
    headers: { Accept: "application/json", "User-Agent": "signal-btc-dashboard/1.0" },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    throw new Error(`Coinbase request failed with status ${response.status}`)
  }
  return (await response.json()) as T
}

export async function getMarketSnapshot(timeframe: Timeframe): Promise<MarketSnapshot> {
  const [stats, rawCandles] = await Promise.all([
    getJson<CoinbaseStats>(`/products/${PRODUCT_ID}/stats`),
    getJson<RawCandle[]>(
      `/products/${PRODUCT_ID}/candles?granularity=${GRANULARITY[timeframe]}&limit=${HISTORY_LIMIT}`,
    ),
  ])

  const candles = rawCandles
    .map(([time, low, high, open, close, volume]) => ({
      time: time * 1000,
      low,
      high,
      open,
      close,
      volume,
    }))
    .sort((a, b) => a.time - b.time)

  if (candles.length < MIN_CANDLES) {
    throw new Error("Not enough candle history returned by Coinbase")
  }

  const price = Number(stats.last)
  const open24h = Number(stats.open)
  const high24h = Number(stats.high)
  const low24h = Number(stats.low)
  const volumeBtc = Number(stats.volume)

  if (![price, open24h, high24h, low24h, volumeBtc].every(Number.isFinite)) {
    throw new Error("Unexpected market stats returned by Coinbase")
  }

  const change24hAbs = price - open24h
  const change24hPct = open24h === 0 ? 0 : (change24hAbs / open24h) * 100
  const rangePosition = clamp(
    high24h === low24h ? 50 : ((price - low24h) / (high24h - low24h)) * 100,
    0,
    100,
  )

  const closes = candles.map((candle) => candle.close)
  closes[closes.length - 1] = price

  const ema20 = emaSeries(closes, 20)
  const rsi = rsiSeries(closes, 14)
  const macd = macdSeries(closes)

  const scoreAt = (index: number): number | null => {
    const ema = ema20[index]
    const rsiValue = rsi[index]
    const histogram = macd.histogram[index]
    if (Number.isNaN(ema) || Number.isNaN(rsiValue) || Number.isNaN(histogram)) return null
    let score = 0
    score += closes[index] > ema ? 1 : -1
    score += histogram > 0 ? 1 : -1
    if (rsiValue >= 55) score += 1
    else if (rsiValue <= 45) score -= 1
    return score
  }

  const lastIndex = closes.length - 1
  const currentScore = scoreAt(lastIndex) ?? 0
  const rsiNow = Number.isNaN(rsi[lastIndex]) ? 50 : rsi[lastIndex]
  const emaNow = Number.isNaN(ema20[lastIndex]) ? price : ema20[lastIndex]
  const histNow = Number.isNaN(macd.histogram[lastIndex]) ? 0 : macd.histogram[lastIndex]

  let previousHistogram = histNow
  for (let i = lastIndex - 1; i >= 0; i -= 1) {
    if (!Number.isNaN(macd.histogram[i])) {
      previousHistogram = macd.histogram[i]
      break
    }
  }

  const recentHistogram = macd.histogram.slice(-30).filter((value) => !Number.isNaN(value))
  const histogramScale = Math.max(...recentHistogram.map((value) => Math.abs(value)), 0.01)
  const histogramMeter = Math.round(clamp(50 + (histNow / histogramScale) * 50, 0, 100))

  let macdValue = histNow >= 0 ? "Above signal" : "Below signal"
  if (histNow > 0 && previousHistogram <= 0) macdValue = "Bullish cross"
  else if (histNow < 0 && previousHistogram >= 0) macdValue = "Bearish cross"

  const emaDistancePct = emaNow === 0 ? 0 : ((price - emaNow) / emaNow) * 100
  const emaMeter = Math.round(clamp(50 + emaDistancePct * 20, 5, 95))

  const indicators: MarketIndicator[] = [
    {
      name: "RSI (14)",
      value: rsiNow.toFixed(1),
      detail: rsiZone(rsiNow),
      meter: Math.round(clamp(rsiNow, 0, 100)),
    },
    {
      name: "MACD",
      value: macdValue,
      detail: `Histogram ${histNow >= 0 ? "+" : "−"}$${Math.abs(histNow).toFixed(2)}`,
      meter: Math.round(clamp(histogramMeter, 0, 100)),
    },
    {
      name: "EMA trend",
      value: price >= emaNow ? "Above EMA 20" : "Below EMA 20",
      detail: `${emaDistancePct >= 0 ? "+" : "−"}${Math.abs(emaDistancePct).toFixed(2)}% vs EMA`,
      meter: emaMeter,
    },
  ]

  const sentimentScore = Math.round(
    clamp(rsiNow * 0.4 + (histNow > 0 ? 75 : 35) * 0.3 + (price > emaNow ? 75 : 35) * 0.3, 0, 100),
  )

  const chartCandles = candles.slice(-CHART_POINTS[timeframe])
  const chart = chartCandles.map((candle) => ({ time: candle.time, price: candle.close }))
  chart[chart.length - 1] = { ...chart[chart.length - 1], price }
  const intervalStart = chart[0].price
  const intervalChangeAbs = price - intervalStart
  const intervalChangePct = intervalStart === 0 ? 0 : (intervalChangeAbs / intervalStart) * 100

  const events: SignalEvent[] = []
  let previousDirection: SignalDirection | null = null
  for (let i = 0; i < closes.length; i += 1) {
    const score = scoreAt(i)
    if (score === null) continue
    const direction = directionFromScore(score)
    if (previousDirection !== null && direction !== previousDirection) {
      events.push({
        kind: direction,
        title:
          direction === "up"
            ? "Upward bias detected"
            : direction === "down"
              ? "Downward bias detected"
              : "Bias turned neutral",
        detail: `${timeframe} timeframe · score ${score > 0 ? "+" : ""}${score} of 3`,
        time: candles[i].time,
      })
    }
    previousDirection = direction
  }

  const activity = events.length
    ? events.slice(-3).reverse()
    : [
        {
          kind: directionFromScore(currentScore),
          title: "Reading unchanged",
          detail: `${timeframe} timeframe · score ${currentScore > 0 ? "+" : ""}${currentScore} of 3`,
          time: candles[lastIndex].time,
        },
      ]

  return {
    source: "Coinbase Exchange",
    updatedAt: Date.now(),
    price,
    change24hAbs,
    change24hPct,
    high24h,
    low24h,
    rangePosition,
    volumeBtc,
    volumeNotionalUsd: volumeBtc * price,
    timeframe,
    intervalChangeAbs,
    intervalChangePct,
    chart,
    indicators,
    signal: {
      direction: directionFromScore(currentScore),
      strength: strengthFromScore(currentScore),
      confidence: 50 + Math.abs(currentScore) * 10,
      score: currentScore,
      maxScore: 3,
    },
    sentiment: { score: sentimentScore, label: sentimentLabel(sentimentScore) },
    activity,
  }
}

export const MARKET_REFRESH_MS = 15_000
