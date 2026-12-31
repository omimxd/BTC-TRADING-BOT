import {
  computeSeries,
  detectFvgs,
  detectLiquidity,
  findSwings,
  volumeProfile,
  type FairValueGap,
  type LiquidityPool,
  type Nullable,
  type VolumeProfile,
} from "./indicators"
import {
  ANALYSIS_TIMEFRAMES,
  type AnalysisTimeframe,
  type Candle,
  type Direction,
} from "./types"

export function lastNonNull(arr: Nullable[]): number | null {
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    if (arr[i] !== null) return arr[i] as number
  }
  return null
}

export type TimeframeAnalysis = {
  timeframe: AnalysisTimeframe
  lastCandleTime: number
  price: number
  lastBarUp: boolean
  biasScore: number
  bias: Direction
  trend: "bullish" | "bearish" | "neutral"
  ema: {
    e13: number | null
    e34: number | null
    e200: number | null
    stack: "bullish" | "bearish" | "mixed"
    priceAboveE200: boolean | null
  }
  momentum: {
    rsi: number | null
    rsiZone: string
    macdHist: number | null
    macdState: "bullish" | "bearish" | "bullish-cross" | "bearish-cross" | "unknown"
  }
  volatility: { atr: number | null; atrPct: number | null }
  volume: { rvol: number | null }
  structure: {
    higherHighs: boolean
    higherLows: boolean
    lastSwingHigh: number | null
    lastSwingLow: number | null
  }
  profile: VolumeProfile | null
  fvgs: FairValueGap[]
  liquidity: {
    pools: LiquidityPool[]
    openAbove: LiquidityPool | null
    openBelow: LiquidityPool | null
    recentSweeps: LiquidityPool[]
  }
  /** compact series for charts */
  series: {
    ema13: Nullable[]
    ema34: Nullable[]
    ema200: Nullable[]
    rsi14: Nullable[]
    atr14: Nullable[]
  }
}

function rsiZone(rsi: number | null): string {
  if (rsi === null) return "n/a"
  if (rsi >= 70) return "Overbought"
  if (rsi >= 55) return "Bullish momentum"
  if (rsi > 45) return "Neutral"
  if (rsi > 30) return "Bearish momentum"
  return "Oversold"
}

function parseDirection(score: number): Direction {
  if (score >= 20) return "long"
  if (score <= -20) return "short"
  return "neutral"
}

export function analyzeTimeframe(timeframe: AnalysisTimeframe, candles: Candle[]): TimeframeAnalysis {
  const n = candles.length
  if (n < 30) throw new Error(`Not enough ${timeframe} candles for analysis (${n})`)
  const s = computeSeries(candles)
  const last = candles[n - 1]
  const price = last.close

  const e13 = lastNonNull(s.ema13)
  const e34 = lastNonNull(s.ema34)
  const e200 = lastNonNull(s.ema200)
  const rsiNow = lastNonNull(s.rsi14)
  const histNow = lastNonNull(s.macdHist)
  const atrNow = lastNonNull(s.atr14)
  const rvolNow = lastNonNull(s.rvol20)

  let score = 0
  if (e13 !== null) score += price > e13 ? 10 : -10
  if (e13 !== null && e34 !== null) score += e13 > e34 ? 10 : -10
  if (e34 !== null && e200 !== null) score += e34 > e200 ? 10 : -10
  if (e200 !== null) score += price > e200 ? 10 : -10
  if (rsiNow !== null) score += Math.max(-25, Math.min(25, ((rsiNow - 50) / 50) * 25))
  if (histNow !== null && atrNow !== null && atrNow > 0) {
    score += Math.max(-15, Math.min(15, (histNow / atrNow) * 100))
  }

  const swingWindow = candles.slice(-140)
  const swings = findSwings(swingWindow, 2, 2)
  const lastHighs = swings.highs.slice(-2)
  const lastLows = swings.lows.slice(-2)
  const higherHighs = lastHighs.length === 2 && lastHighs[1].price > lastHighs[0].price
  const higherLows = lastLows.length === 2 && lastLows[1].price > lastLows[0].price
  if (lastHighs.length === 2) score += higherHighs ? 5 : -5
  if (lastLows.length === 2) score += higherLows ? 5 : -5

  score = Math.max(-100, Math.min(100, Math.round(score * 10) / 10))

  const stack: TimeframeAnalysis["ema"]["stack"] =
    e13 !== null && e34 !== null && e200 !== null
      ? e13 > e34 && e34 > e200
        ? "bullish"
        : e13 < e34 && e34 < e200
          ? "bearish"
          : "mixed"
      : "mixed"

  let macdState: TimeframeAnalysis["momentum"]["macdState"] = "unknown"
  if (histNow !== null) {
    const prevIdx = n - 2
    const prevHist = prevIdx >= 0 ? s.macdHist[prevIdx] : null
    if (histNow > 0) macdState = prevHist !== null && prevHist <= 0 ? "bullish-cross" : "bullish"
    else macdState = prevHist !== null && prevHist >= 0 ? "bearish-cross" : "bearish"
  }

  const profile = volumeProfile(candles, { lookback: Math.min(n, 96), bins: 48 })
  const fvgs = detectFvgs(candles, s.atr14, { lookback: Math.min(n, 320), maxGaps: 30 })
  const pools = detectLiquidity(candles, { lookback: Math.min(n, 220) })
  const sweepCutoff = candles[Math.max(0, n - 13)].time
  const recentSweeps = pools.filter((p) => p.swept && p.sweptAt !== null && p.sweptAt >= sweepCutoff)
  const openPools = pools.filter((p) => !p.swept)
  const openAbove = openPools
    .filter((p) => p.price > price)
    .sort((a, b) => a.price - b.price)[0] ?? null
  const openBelow = openPools
    .filter((p) => p.price < price)
    .sort((a, b) => b.price - a.price)[0] ?? null

  const trend: TimeframeAnalysis["trend"] =
    stack === "bullish" && (e200 === null || price > e200)
      ? "bullish"
      : stack === "bearish" && (e200 === null || price < e200)
        ? "bearish"
        : "neutral"

  return {
    timeframe,
    lastCandleTime: last.time,
    price,
    lastBarUp: last.close >= last.open,
    biasScore: score,
    bias: parseDirection(score),
    trend,
    ema: {
      e13,
      e34,
      e200,
      stack,
      priceAboveE200: e200 === null ? null : price > e200,
    },
    momentum: {
      rsi: rsiNow,
      rsiZone: rsiZone(rsiNow),
      macdHist: histNow,
      macdState,
    },
    volatility: {
      atr: atrNow,
      atrPct: atrNow !== null && price > 0 ? (atrNow / price) * 100 : null,
    },
    volume: { rvol: rvolNow },
    structure: {
      higherHighs,
      higherLows,
      lastSwingHigh: lastHighs.at(-1)?.price ?? null,
      lastSwingLow: lastLows.at(-1)?.price ?? null,
    },
    profile,
    fvgs,
    liquidity: { pools, openAbove, openBelow, recentSweeps },
    series: {
      ema13: s.ema13,
      ema34: s.ema34,
      ema200: s.ema200,
      rsi14: s.rsi14,
      atr14: s.atr14,
    },
  }
}

export type ConfluenceFactor = {
  id: string
  label: string
  weight: number
  longPoints: number
  shortPoints: number
  active: "long" | "short" | "neutral"
  detail: string
}

export type TradePlan = {
  side: "long" | "short"
  entry: number
  stop: number
  target1: number
  target2: number
  risk: number
  reward1: number
  riskReward: number
  stopBasis: string
  targetBasis: string
}

export type ConfluenceResult = {
  method: "signal.quant.confluence.v1"
  direction: Direction
  grade: "A" | "B" | "C" | "D"
  confidence: number
  longScore: number
  shortScore: number
  factors: ConfluenceFactor[]
  plan: TradePlan | null
  summary: string
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export function buildConfluence(
  analyses: Record<AnalysisTimeframe, TimeframeAnalysis>,
): ConfluenceResult {
  const tf4h = analyses["4h"]
  const tf1h = analyses["1h"]
  const tf15 = analyses["15m"]
  const price = tf1h.price
  const atr = tf1h.volatility.atr ?? price * 0.005
  const factors: ConfluenceFactor[] = []

  const dirValue = (d: Direction) => (d === "long" ? 1 : d === "short" ? -1 : 0)

  // 1. Multi-timeframe trend alignment
  {
    const align = (dirValue(tf4h.bias) * 1.0 + dirValue(tf1h.bias) * 1.2 + dirValue(tf15.bias) * 0.6) / 2.8
    const longPoints = Math.round(clamp01(align) * 24)
    const shortPoints = Math.round(clamp01(-align) * 24)
    factors.push({
      id: "mtf",
      label: "Multi-timeframe alignment",
      weight: 24,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail: `4h ${tf4h.bias} (${tf4h.biasScore}) · 1h ${tf1h.bias} (${tf1h.biasScore}) · 15m ${tf15.bias} (${tf15.biasScore})`,
    })
  }

  // 2. EMA stack on the signal timeframe
  {
    const checks = [
      tf1h.ema.e13 !== null && price > tf1h.ema.e13,
      tf1h.ema.e13 !== null && tf1h.ema.e34 !== null && tf1h.ema.e13 > tf1h.ema.e34,
      tf1h.ema.e34 !== null && tf1h.ema.e200 !== null && tf1h.ema.e34 > tf1h.ema.e200,
      tf1h.ema.e200 !== null && price > tf1h.ema.e200,
    ]
    const bearChecks = [
      tf1h.ema.e13 !== null && price < tf1h.ema.e13,
      tf1h.ema.e13 !== null && tf1h.ema.e34 !== null && tf1h.ema.e13 < tf1h.ema.e34,
      tf1h.ema.e34 !== null && tf1h.ema.e200 !== null && tf1h.ema.e34 < tf1h.ema.e200,
      tf1h.ema.e200 !== null && price < tf1h.ema.e200,
    ]
    const longPoints = checks.filter(Boolean).length * 3
    const shortPoints = bearChecks.filter(Boolean).length * 3
    factors.push({
      id: "ema",
      label: "EMA 13/34/200 stack",
      weight: 12,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail: `Stack ${tf1h.ema.stack} · ${longPoints ? `${longPoints}/12 bullish checks` : `${shortPoints}/12 bearish checks`}`,
    })
  }

  // 3. Higher-timeframe EMA200 regime
  {
    const above = tf4h.ema.priceAboveE200
    const stackBull = tf4h.ema.e34 !== null && tf4h.ema.e200 !== null && tf4h.ema.e34 > tf4h.ema.e200
    let longPoints = 0
    let shortPoints = 0
    if (above === true) longPoints = stackBull ? 10 : 6
    else if (above === false) shortPoints = stackBull ? 6 : 10
    factors.push({
      id: "regime",
      label: "4h regime vs EMA 200",
      weight: 10,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail: above === null ? "EMA 200 unavailable" : `4h price ${above ? "above" : "below"} EMA 200`,
    })
  }

  // 4. RSI momentum
  {
    const r = tf1h.momentum.rsi
    let longPoints = 0
    let shortPoints = 0
    if (r !== null) {
      if (r >= 52 && r <= 68) longPoints = 10
      else if (r > 68 && r < 75) longPoints = 5
      else if (r >= 75) longPoints = 2
      else if (r <= 48 && r >= 32) shortPoints = 10
      else if (r < 32 && r > 25) shortPoints = 5
      else if (r <= 25) shortPoints = 2
    }
    factors.push({
      id: "rsi",
      label: "RSI (14) momentum",
      weight: 10,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail: r === null ? "RSI unavailable" : `RSI ${r.toFixed(1)} — ${tf1h.momentum.rsiZone}`,
    })
  }

  // 5. MACD
  {
    const hist = tf1h.momentum.macdHist
    const state = tf1h.momentum.macdState
    let longPoints = 0
    let shortPoints = 0
    if (hist !== null) {
      if (hist > 0) {
        longPoints = state === "bullish-cross" ? 10 : hist / atr > 0.15 ? 8 : 6
      } else {
        shortPoints = state === "bearish-cross" ? 10 : hist / atr < -0.15 ? 8 : 6
      }
    }
    factors.push({
      id: "macd",
      label: "MACD histogram",
      weight: 10,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail: hist === null ? "MACD unavailable" : `${state.replace("-", " ")} · hist ${hist >= 0 ? "+" : "−"}$${Math.abs(hist).toFixed(1)}`,
    })
  }

  // 6. Relative volume
  {
    const rv = tf1h.volume.rvol
    let longPoints = 0
    let shortPoints = 0
    if (rv !== null && rv >= 1.5) {
      if (tf1h.lastBarUp) longPoints = 6
      else shortPoints = 6
    } else if (rv !== null && rv >= 1.1) {
      if (tf1h.lastBarUp) longPoints = 3
      else shortPoints = 3
    }
    factors.push({
      id: "rvol",
      label: "Relative volume",
      weight: 6,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail:
        rv === null
          ? "RVOL unavailable"
          : `${rv.toFixed(2)}× 20-bar average (${tf1h.lastBarUp ? "buyers in control" : "sellers in control"})`,
    })
  }

  // 7. Volume profile location
  {
    const vp = tf1h.profile
    let longPoints = 0
    let shortPoints = 0
    let detail = "Volume profile unavailable"
    if (vp) {
      if (price > vp.vah) {
        longPoints = 8
        detail = `Above value area high $${vp.vah.toFixed(0)} — acceptance`
      } else if (price > vp.poc) {
        longPoints = 5
        detail = `Above POC $${vp.poc.toFixed(0)}, inside value area`
      } else if (price < vp.val) {
        shortPoints = 8
        detail = `Below value area low $${vp.val.toFixed(0)} — rejection`
      } else if (price < vp.poc) {
        shortPoints = 5
        detail = `Below POC $${vp.poc.toFixed(0)}, inside value area`
      } else {
        detail = "At POC"
      }
    }
    factors.push({
      id: "profile",
      label: "Volume profile position",
      weight: 8,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail,
    })
  }

  // 8. FVG / iFVG confluence
  {
    const near = (dir: "bullish" | "bearish") => {
      const zone = tf1h.fvgs
        .filter((g) => g.activeDirection === dir && g.state !== "filled")
        .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))[0]
      if (!zone) return { points: 0, detail: `No ${dir} FVG nearby` }
      const distAtr = (Math.abs(zone.distancePct) / 100) * price / atr
      const base = distAtr <= 0.75 ? 9 : distAtr <= 1.5 ? 6 : distAtr <= 2.5 ? 3 : 0
      const bonus = zone.state === "inverted" ? 1 : 0
      const points = Math.min(10, base + (base > 0 ? bonus : 0))
      const label = zone.state === "inverted" ? "iFVG" : zone.state === "tested" ? "tested FVG" : "open FVG"
      return {
        points,
        detail: `${label} ${zone.bottom.toFixed(0)}–${zone.top.toFixed(0)} (${distAtr.toFixed(2)} ATR)`,
      }
    }
    const sup = near("bullish")
    const res = near("bearish")
    factors.push({
      id: "fvg",
      label: "FVG / iFVG zones",
      weight: 10,
      longPoints: sup.points,
      shortPoints: res.points,
      active: sup.points > res.points ? "long" : res.points > sup.points ? "short" : "neutral",
      detail: `Support: ${sup.detail}. Resistance: ${res.detail}.`,
    })
  }

  // 9. Liquidity sweeps & pools
  {
    let longPoints = 0
    let shortPoints = 0
    const details: string[] = []
    const reclaimedLow = tf1h.liquidity.recentSweeps.find((p) => p.side === "low" && p.reclaimed)
    const reclaimedHigh = tf1h.liquidity.recentSweeps.find((p) => p.side === "high" && p.reclaimed)
    if (reclaimedLow) {
      longPoints += 10
      details.push(`reclaimed low sweep $${reclaimedLow.price.toFixed(0)}`)
    }
    if (reclaimedHigh) {
      shortPoints += 10
      details.push(`rejected high sweep $${reclaimedHigh.price.toFixed(0)}`)
    }
    const above = tf1h.liquidity.openAbove
    const below = tf1h.liquidity.openBelow
    if (above) {
      const d = ((above.price - price) / atr) as number
      if (d <= 1.5) {
        longPoints += reclaimedLow ? 0 : 5
        shortPoints += 3
        details.push(`resting highs $${above.price.toFixed(0)} (${d.toFixed(1)} ATR above)`)
      }
    }
    if (below) {
      const d = ((price - below.price) / atr) as number
      if (d <= 1.5) {
        shortPoints += reclaimedHigh ? 0 : 5
        longPoints += 3
        details.push(`resting lows $${below.price.toFixed(0)} (${d.toFixed(1)} ATR below)`)
      }
    }
    longPoints = Math.min(10, longPoints)
    shortPoints = Math.min(10, shortPoints)
    factors.push({
      id: "liquidity",
      label: "Liquidity pools & sweeps",
      weight: 10,
      longPoints,
      shortPoints,
      active: longPoints > shortPoints ? "long" : shortPoints > longPoints ? "short" : "neutral",
      detail: details.length ? details.join(" · ") : "No nearby pools or sweeps",
    })
  }

  const longScore = Math.min(100, factors.reduce((s, f) => s + f.longPoints, 0))
  const shortScore = Math.min(100, factors.reduce((s, f) => s + f.shortPoints, 0))
  const diff = longScore - shortScore
  const direction: Direction =
    longScore >= 45 && diff >= 12 ? "long" : shortScore >= 45 && -diff >= 12 ? "short" : "neutral"
  const top = Math.max(longScore, shortScore)
  const grade: ConfluenceResult["grade"] = direction === "neutral" ? "D" : top >= 70 ? "A" : top >= 55 ? "B" : "C"

  let plan: TradePlan | null = null
  if (direction !== "neutral") {
    const side = direction
    const supportZones = tf1h.fvgs.filter((g) => g.activeDirection === "bullish" && g.state !== "filled")
    const resistanceZones = tf1h.fvgs.filter((g) => g.activeDirection === "bearish" && g.state !== "filled")
    const lowPools = tf1h.liquidity.pools.filter((p) => p.side === "low" && !p.swept)
    const highPools = tf1h.liquidity.pools.filter((p) => p.side === "high" && !p.swept)

    if (side === "long") {
      const candidates: { price: number; basis: string }[] = []
      for (const g of supportZones) if (g.bottom < price) candidates.push({ price: g.bottom, basis: "FVG support" })
      for (const p of lowPools) if (p.price < price) candidates.push({ price: p.price, basis: "liquidity low" })
      if (tf1h.structure.lastSwingLow && tf1h.structure.lastSwingLow < price)
        candidates.push({ price: tf1h.structure.lastSwingLow, basis: "swing low" })
      const structural = candidates
        .filter((c) => price - c.price >= 0.5 * atr && price - c.price <= 3 * atr)
        .sort((a, b) => b.price - a.price)[0]
      const stop = (structural?.price ?? price - 1.5 * atr) - 0.3 * atr
      const risk = price - stop
      const poolTargets = highPools
        .filter((p) => p.price > price + 0.8 * atr)
        .sort((a, b) => a.price - b.price)
      const target1 = Math.max(price + 1.2 * risk, poolTargets[0]?.price ?? (tf1h.profile && tf1h.profile.vah > price ? tf1h.profile.vah : price + 2 * risk))
      plan = {
        side,
        entry: price,
        stop,
        target1,
        target2: price + 2 * risk,
        risk,
        reward1: target1 - price,
        riskReward: (target1 - price) / risk,
        stopBasis: structural ? `${structural.basis} $${structural.price.toFixed(0)} − 0.3 ATR` : "1.5 ATR below entry",
        targetBasis: poolTargets[0] ? `liquidity high $${poolTargets[0].price.toFixed(0)}` : "2R measured move",
      }
    } else {
      const candidates: { price: number; basis: string }[] = []
      for (const g of resistanceZones) if (g.top > price) candidates.push({ price: g.top, basis: "FVG resistance" })
      for (const p of highPools) if (p.price > price) candidates.push({ price: p.price, basis: "liquidity high" })
      if (tf1h.structure.lastSwingHigh && tf1h.structure.lastSwingHigh > price)
        candidates.push({ price: tf1h.structure.lastSwingHigh, basis: "swing high" })
      const structural = candidates
        .filter((c) => c.price - price >= 0.5 * atr && c.price - price <= 3 * atr)
        .sort((a, b) => a.price - b.price)[0]
      const stop = (structural?.price ?? price + 1.5 * atr) + 0.3 * atr
      const risk = stop - price
      const poolTargets = lowPools
        .filter((p) => p.price < price - 0.8 * atr)
        .sort((a, b) => b.price - a.price)
      const target1 = Math.min(price - 1.2 * risk, poolTargets[0]?.price ?? (tf1h.profile && tf1h.profile.val < price ? tf1h.profile.val : price - 2 * risk))
      plan = {
        side,
        entry: price,
        stop,
        target1,
        target2: price - 2 * risk,
        risk,
        reward1: price - target1,
        riskReward: (price - target1) / risk,
        stopBasis: structural ? `${structural.basis} $${structural.price.toFixed(0)} + 0.3 ATR` : "1.5 ATR above entry",
        targetBasis: poolTargets[0] ? `liquidity low $${poolTargets[0].price.toFixed(0)}` : "2R measured move",
      }
    }
  }

  const pointsFor = (f: ConfluenceFactor, side: Direction) =>
    side === "long" ? f.longPoints : side === "short" ? f.shortPoints : 0
  const active = factors
    .filter((f) => f.active === direction && pointsFor(f, direction) > 0)
    .sort((a, b) => pointsFor(b, direction) - pointsFor(a, direction))
  const summary =
    direction === "neutral"
      ? `No edge: long ${longScore} vs short ${shortScore}. Stand aside until alignment improves.`
      : `${grade}-grade ${direction} setup (${top}/100). ${active
          .slice(0, 3)
          .map((f) => f.label.toLowerCase())
          .join(", ")} lead the read.`

  return {
    method: "signal.quant.confluence.v1",
    direction,
    grade,
    confidence: top,
    longScore,
    shortScore,
    factors,
    plan,
    summary,
  }
}

export function analyzeAllFrames(candlesByFrame: Record<AnalysisTimeframe, Candle[]>) {
  const analyses = Object.fromEntries(
    ANALYSIS_TIMEFRAMES.map((tf) => [tf, analyzeTimeframe(tf, candlesByFrame[tf])]),
  ) as Record<AnalysisTimeframe, TimeframeAnalysis>
  const confluence = buildConfluence(analyses)
  return { analyses, confluence }
}
