import fs from "node:fs"
import path from "node:path"
import { getDb } from "@/lib/db"
import { computeSeries, ema, type Nullable } from "./indicators"
import { dropFormingCandle } from "./model"
import { loadCandles, resampleCandles } from "./store"
import { GRANULARITY, type Candle } from "./types"

export type BacktestConfig = {
  startingEquity: number
  riskPct: number
  feeRate: number
  slippage: number
  stopAtr: number
  targetAtr: number
  timeStopBars: number
  minRuleScore: number
  minScoreDiff: number
  mlThreshold: number
  maxNotionalX: number
  cooldownBars: number
}

export const DEFAULT_BACKTEST_CONFIG: BacktestConfig = {
  startingEquity: 1000,
  riskPct: 0.01,
  feeRate: 0.0005,
  slippage: 0.0002,
  stopAtr: 1.5,
  targetAtr: 3,
  timeStopBars: 72,
  minRuleScore: 32,
  minScoreDiff: 22,
  mlThreshold: 0.45,
  maxNotionalX: 1,
  cooldownBars: 6,
}

export type BacktestTrade = {
  side: "long" | "short"
  entryTime: number
  exitTime: number
  entry: number
  exit: number
  qty: number
  stop: number
  target: number
  pnl: number
  pnlPct: number
  exitReason: string
  barsHeld: number
}

export type BacktestMetrics = {
  totalReturnPct: number
  buyHoldReturnPct: number
  trades: number
  winRate: number | null
  profitFactor: number | null
  maxDrawdownPct: number
  sharpe: number
  avgTradePct: number | null
  avgHoldBars: number | null
  expectancyPct: number | null
  feesPaid: number
  finalEquity: number
  startingEquity: number
}

export type BacktestResult = {
  name: string
  description: string
  from: number
  to: number
  bars: number
  metrics: BacktestMetrics
  equityCurve: { time: number; equity: number }[]
  trades: BacktestTrade[]
  monthlyReturns: { month: string; retPct: number }[]
}

export type BacktestReport = {
  generatedAt: number
  config: BacktestConfig
  rule: BacktestResult
  oos: {
    from: number
    to: number
    bars: number
    rule: BacktestResult
    ml: BacktestResult
    combined: BacktestResult
  }
  notes: string[]
}

type Prepared = {
  candles: Candle[]
  atr: Nullable[]
  longScore: number[]
  shortScore: number[]
  ml: Map<number, { pDown: number; pFlat: number; pUp: number }>
}

export function loadOosPredictions(): Map<number, { pDown: number; pFlat: number; pUp: number }> {
  const file = path.join(process.cwd(), "models", "oos_predictions.json")
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
    rows: { time: number; pDown: number; pFlat: number; pUp: number }[]
  }
  return new Map(raw.rows.map((r) => [r.time, { pDown: r.pDown, pFlat: r.pFlat, pUp: r.pUp }]))
}

/**
 * Rule score using only causal indicators available at each 1h bar close.
 * Mirrors the technical pillars of the confluence engine: EMA stack, 4h regime,
 * RSI, MACD momentum and relative volume (max 48 points per side).
 */
function buildRuleScores(candles: Candle[], series: ReturnType<typeof computeSeries>) {
  const n = candles.length
  const longScore = new Array<number>(n).fill(0)
  const shortScore = new Array<number>(n).fill(0)
  const hourly = candles
  const h4 = resampleCandles(hourly, 14400)
  const h4e34 = ema(h4.map((c) => c.close), 34)
  const h4e200 = ema(h4.map((c) => c.close), 200)

  // Regime of the most recent *completed* 4h candle for each 1h bar (no lookahead).
  const regime = new Array<number>(n).fill(0)
  let completed = -1
  for (let i = 0; i < n; i += 1) {
    const bucketStart = Math.floor(candles[i].time / 14400) * 14400
    while (completed + 1 < h4.length && h4[completed + 1].time + 14400 <= bucketStart) completed += 1
    if (completed >= 0 && h4e200[completed] !== null) {
      const above = h4[completed].close > (h4e200[completed] as number)
      const bullStack = h4e34[completed] !== null && (h4e34[completed] as number) > (h4e200[completed] as number)
      regime[i] = above ? (bullStack ? 10 : 6) : bullStack ? -6 : -10
    }
  }

  for (let i = 1; i < n; i += 1) {
    const c = candles[i]
    const e13 = series.ema13[i]
    const e34 = series.ema34[i]
    const e200 = series.ema200[i]
    const rsiNow = series.rsi14[i]
    const hist = series.macdHist[i]
    const atrNow = series.atr14[i]
    const rv = series.rvol20[i]
    let l = 0
    let s = 0

    if (e13 !== null) (c.close > e13 ? (l += 3) : (s += 3))
    if (e13 !== null && e34 !== null) (e13 > e34 ? (l += 3) : (s += 3))
    if (e34 !== null && e200 !== null) (e34 > e200 ? (l += 3) : (s += 3))
    if (e200 !== null) (c.close > e200 ? (l += 3) : (s += 3))
    if (regime[i] > 0) l += regime[i]
    else if (regime[i] < 0) s += -regime[i]

    if (rsiNow !== null) {
      if (rsiNow >= 52 && rsiNow <= 68) l += 10
      else if (rsiNow > 68 && rsiNow < 75) l += 5
      else if (rsiNow >= 75) l += 2
      else if (rsiNow <= 48 && rsiNow >= 32) s += 10
      else if (rsiNow < 32 && rsiNow > 25) s += 5
      else if (rsiNow <= 25) s += 2
    }
    if (hist !== null && atrNow !== null && atrNow > 0) {
      const prev = series.macdHist[i - 1] ?? hist
      if (hist > 0) l += prev <= 0 ? 10 : hist / atrNow > 0.15 ? 8 : 6
      else s += prev >= 0 ? 10 : hist / atrNow < -0.15 ? 8 : 6
    }
    if (rv !== null) {
      const upBar = c.close >= c.open
      const pts = rv >= 1.5 ? 6 : rv >= 1.1 ? 3 : 0
      if (pts) upBar ? (l += pts) : (s += pts)
    }
    longScore[i] = Math.min(48, l)
    shortScore[i] = Math.min(48, s)
  }

  return { longScore, shortScore }
}

function prepare(): Prepared {
  const candles = dropFormingCandle(loadCandles("1h"), GRANULARITY["1h"])
  if (candles.length < 500) throw new Error("Not enough 1h candles for backtesting")
  const series = computeSeries(candles)
  const { longScore, shortScore } = buildRuleScores(candles, series)
  return { candles, atr: series.atr14, longScore, shortScore, ml: loadOosPredictions() }
}

type SignalFn = (i: number) => 1 | -1 | 0

function round(v: number, digits = 2) {
  const f = 10 ** digits
  return Math.round(v * f) / f
}

function simulate(
  prepared: Prepared,
  options: {
    name: string
    description: string
    startIdx: number
    endIdx: number
    config: BacktestConfig
    signal: SignalFn
  },
): BacktestResult {
  const { candles, atr } = prepared
  const { startIdx, endIdx, config, signal } = options
  let equity = config.startingEquity
  let peak = equity
  let maxDrawdownPct = 0
  let feesPaid = 0
  let position: {
    side: 1 | -1
    entry: number
    stop: number
    target: number
    qty: number
    entryFee: number
    entryIndex: number
    entryTime: number
    barsHeld: number
    atr: number
  } | null = null
  const trades: BacktestTrade[] = []
  const curve: { time: number; equity: number }[] = []
  const barReturns: number[] = []
  let lastExitIndex = -Infinity

  const closePosition = (exitRaw: number, exitTime: number, reason: string) => {
    if (!position) return
    const pos = position
    const exit = exitRaw * (1 - pos.side * config.slippage)
    const gross = pos.side * (exit - pos.entry) * pos.qty
    const exitFee = exit * pos.qty * config.feeRate
    const net = gross - pos.entryFee - exitFee
    equity += gross - exitFee
    feesPaid += exitFee
    trades.push({
      side: pos.side === 1 ? "long" : "short",
      entryTime: pos.entryTime,
      exitTime,
      entry: round(pos.entry, 2),
      exit: round(exit, 2),
      qty: round(pos.qty, 6),
      stop: round(pos.stop, 2),
      target: round(pos.target, 2),
      pnl: round(net, 2),
      pnlPct: round((net / (pos.entry * pos.qty)) * 100, 3),
      exitReason: reason,
      barsHeld: pos.barsHeld,
    })
    position = null
  }

  let prevMark = equity
  for (let i = startIdx; i < endIdx; i += 1) {
    const c = candles[i]
    if (position) {
      const pos = position
      pos.barsHeld += 1
      if (pos.side === 1) {
        // Conservative: if a bar spans both stop and target, the stop is assumed first.
        if (c.low <= pos.stop) closePosition(pos.stop, c.time, "Stop loss")
        else if (c.high >= pos.target) closePosition(pos.target, c.time, "Target hit")
      } else {
        if (c.high >= pos.stop) closePosition(pos.stop, c.time, "Stop loss")
        else if (c.low <= pos.target) closePosition(pos.target, c.time, "Target hit")
      }
      if (position && position.barsHeld >= config.timeStopBars) {
        closePosition(c.close, c.time, "Time stop")
      }
      if (!position) lastExitIndex = i
    }

    const openPnl = position ? position.side * (c.close - position.entry) * position.qty : 0
    const mark = equity + openPnl
    if (prevMark > 0) barReturns.push(mark / prevMark - 1)
    prevMark = mark
    curve.push({ time: c.time, equity: mark })
    if (mark > peak) peak = mark
    const dd = peak > 0 ? ((peak - mark) / peak) * 100 : 0
    if (dd > maxDrawdownPct) maxDrawdownPct = dd

    if (!position && i + 1 < endIdx && i - lastExitIndex >= config.cooldownBars) {
      const side = signal(i)
      const atrValue = atr[i]
      if (side !== 0 && atrValue !== null && atrValue > 0) {
        const next = candles[i + 1]
        const fill = next.open * (1 + side * config.slippage)
        const stop = fill - side * config.stopAtr * atrValue
        const target = fill + side * config.targetAtr * atrValue
        let qty = (equity * config.riskPct) / (config.stopAtr * atrValue)
        qty = Math.min(qty, (equity * config.maxNotionalX) / fill)
        if (qty > 0 && Number.isFinite(qty)) {
          const entryFee = qty * fill * config.feeRate
          equity -= entryFee
          feesPaid += entryFee
          position = {
            side,
            entry: fill,
            stop,
            target,
            qty,
            entryFee,
            entryIndex: i + 1,
            entryTime: next.time,
            barsHeld: 0,
            atr: atrValue,
          }
        }
      }
    }
  }

  if (position) {
    const last = candles[endIdx - 1]
    closePosition(last.close, last.time, "End of test")
    if (curve.length) curve[curve.length - 1].equity = equity
  }

  const startEquity = config.startingEquity
  const finalEquity = curve.length ? curve[curve.length - 1].equity : startEquity
  const wins = trades.filter((t) => t.pnl > 0)
  const losses = trades.filter((t) => t.pnl <= 0)
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0)
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0))
  const meanRet = barReturns.length ? barReturns.reduce((a, b) => a + b, 0) / barReturns.length : 0
  const variance = barReturns.length > 1 ? barReturns.reduce((s, r) => s + (r - meanRet) ** 2, 0) / (barReturns.length - 1) : 0
  const std = Math.sqrt(variance)
  const sharpe = std > 0 ? (meanRet / std) * Math.sqrt(8760) : 0

  const monthly = new Map<string, number>()
  for (const p of curve) {
    const d = new Date(p.time * 1000)
    monthly.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, p.equity)
  }
  const months = [...monthly.entries()]
  const monthlyReturns: { month: string; retPct: number }[] = []
  for (let i = 1; i < months.length; i += 1) {
    const prev = months[i - 1][1]
    if (prev > 0) monthlyReturns.push({ month: months[i][0], retPct: round((months[i][1] / prev - 1) * 100, 2) })
  }

  const step = Math.max(1, Math.ceil(curve.length / 360))
  const downsampled = curve.filter((_, i) => i % step === 0 || i === curve.length - 1)

  return {
    name: options.name,
    description: options.description,
    from: candles[startIdx].time,
    to: candles[endIdx - 1].time,
    bars: endIdx - startIdx,
    metrics: {
      totalReturnPct: round((finalEquity / startEquity - 1) * 100, 2),
      buyHoldReturnPct: round((candles[endIdx - 1].close / candles[startIdx].open - 1) * 100, 2),
      trades: trades.length,
      winRate: trades.length ? round((wins.length / trades.length) * 100, 1) : null,
      profitFactor: grossLoss > 0 ? round(grossProfit / grossLoss, 2) : grossProfit > 0 ? null : 0,
      maxDrawdownPct: round(maxDrawdownPct, 2),
      sharpe: round(sharpe, 2),
      avgTradePct: trades.length ? round(trades.reduce((s, t) => s + t.pnlPct, 0) / trades.length, 3) : null,
      avgHoldBars: trades.length ? round(trades.reduce((s, t) => s + t.barsHeld, 0) / trades.length, 1) : null,
      expectancyPct: trades.length ? round(trades.reduce((s, t) => s + t.pnlPct, 0) / trades.length, 3) : null,
      feesPaid: round(feesPaid, 2),
      finalEquity: round(finalEquity, 2),
      startingEquity: round(startEquity, 2),
    },
    equityCurve: downsampled.map((p) => ({ time: p.time, equity: round(p.equity, 2) })),
    trades: trades.slice(-200),
    monthlyReturns,
  }
}

export function runBacktests(overrides: Partial<BacktestConfig> = {}): BacktestReport {
  const config: BacktestConfig = { ...DEFAULT_BACKTEST_CONFIG, ...overrides }
  const prepared = prepare()
  const { candles, atr, longScore, shortScore, ml } = prepared
  const n = candles.length

  const rawRule = (i: number): 1 | -1 | 0 => {
    const l = longScore[i]
    const s = shortScore[i]
    if (l >= config.minRuleScore && l - s >= config.minScoreDiff) return 1
    if (s >= config.minRuleScore && s - l >= config.minScoreDiff) return -1
    return 0
  }
  // Fresh cross only: enter when the rule flips into a direction, not on every bar while it persists.
  const ruleSignal: SignalFn = (i) => {
    const side = rawRule(i)
    return side !== 0 && rawRule(i - 1) !== side ? side : 0
  }
  const rawMl = (i: number): 1 | -1 | 0 => {
    const row = ml.get(candles[i].time)
    if (!row) return 0
    if (row.pUp >= config.mlThreshold && row.pUp > row.pFlat && row.pUp > row.pDown) return 1
    if (row.pDown >= config.mlThreshold && row.pDown > row.pFlat && row.pDown > row.pUp) return -1
    return 0
  }
  const mlSignal: SignalFn = (i) => {
    const side = rawMl(i)
    return side !== 0 && rawMl(i - 1) !== side ? side : 0
  }
  const combinedSignal: SignalFn = (i) => {
    const r = ruleSignal(i)
    return r !== 0 && r === rawMl(i) ? r : 0
  }

  const oosTimes = [...ml.keys()].sort((a, b) => a - b)
  if (!oosTimes.length) throw new Error("Out-of-sample predictions missing — retrain the model first.")
  const firstOos = candles.findIndex((c) => c.time >= oosTimes[0])
  const lastOos = candles.findIndex((c) => c.time >= oosTimes[oosTimes.length - 1])
  if (firstOos < 0 || lastOos < 0) throw new Error("OOS window does not overlap stored candles")
  const oosStart = Math.max(260, firstOos)
  const oosEnd = Math.min(n, lastOos + 1)

  const rule = simulate(prepared, {
    name: "Technical confluence rules",
    description: "EMA stack, 4h regime, RSI, MACD and RVOL score ≥ 30 with a 20-point lead. Full history.",
    startIdx: 260,
    endIdx: n,
    config,
    signal: ruleSignal,
  })
  const ruleOos = simulate(prepared, {
    name: "Rules (OOS window)",
    description: "Same technical rule set restricted to the model's out-of-sample window.",
    startIdx: oosStart,
    endIdx: oosEnd,
    config,
    signal: ruleSignal,
  })
  const mlResult = simulate(prepared, {
    name: "XGBoost 48h model",
    description: `Enters when a directional class probability ≥ ${(config.mlThreshold * 100).toFixed(0)}% and beats the other two classes. Out-of-sample only.`,
    startIdx: oosStart,
    endIdx: oosEnd,
    config,
    signal: mlSignal,
  })
  const combined = simulate(prepared, {
    name: "Rules + XGBoost agreement",
    description: "Enters only when the technical rules and the model agree on direction. Out-of-sample only.",
    startIdx: oosStart,
    endIdx: oosEnd,
    config,
    signal: combinedSignal,
  })

  void atr

  return {
    generatedAt: Date.now(),
    config,
    rule,
    oos: {
      from: candles[oosStart].time,
      to: candles[oosEnd - 1].time,
      bars: oosEnd - oosStart,
      rule: ruleOos,
      ml: mlResult,
      combined,
    },
    notes: [
      "Signals are evaluated on 1h candle closes; fills happen at the next bar's open with slippage.",
      "Stop is checked before target inside the same bar (conservative). 0.05% taker fee + 0.02% slippage per side.",
      "Risk is 1% of equity per trade with a 1.5 ATR stop, 2.5 ATR target and 48-bar time stop.",
      "The XGBoost and combined strategies trade only inside the held-out test window of the model.",
    ],
  }
}

export function saveBacktestReport(report: BacktestReport) {
  getDb()
    .prepare("INSERT INTO backtests (created_at, `key`, payload) VALUES (?, ?, ?)")
    .run(report.generatedAt, "default-v1", JSON.stringify(report))
}

export function getSavedBacktestReport(): BacktestReport | null {
  const row = getDb()
    .prepare("SELECT payload FROM backtests WHERE `key` = 'default-v1' ORDER BY id DESC LIMIT 1")
    .get() as { payload: string } | undefined
  if (!row) return null
  try {
    return JSON.parse(row.payload) as BacktestReport
  } catch {
    return null
  }
}
