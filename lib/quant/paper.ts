import { getDb, getSetting, setSetting } from "@/lib/db"
import { fetchTickerPrice } from "./coinbase"
import { getMarketSnapshot, type MarketSnapshot } from "./engine"
import {
  getNotificationSettings,
  sendPhoneNotification,
  type NotificationInput,
  type NotificationResult,
} from "./notifications"

export const PAPER_CONFIG = {
  startingCash: 10_000,
  riskPct: 0.01,
  feeRate: 0.0005,
  slippage: 0.0002,
  timeStopHours: 96,
  cooldownMinutes: 60,
  maxNotionalX: 1,
  minConfidence: 58,
} as const

export type PaperPosition = {
  tradeId: number
  side: "long" | "short"
  qty: number
  entry: number
  stop: number
  target: number
  openedAt: number
  grade: string
  confidence: number
  mlProb: number
  modelDirection: string
  entryBarTime: number
  entryFee: number
  notional: number
  stopBasis: string
  targetBasis: string
}

export type PaperTradeRow = {
  id: number
  opened_at: number
  closed_at: number | null
  side: "long" | "short"
  qty: number
  entry: number
  exit: number | null
  stop: number
  target: number
  fee: number
  pnl: number | null
  pnl_pct: number | null
  grade: string | null
  confidence: number | null
  reason: string | null
  exit_reason: string | null
}

export type PaperState = {
  startingCash: number
  cash: number
  equity: number
  markPrice: number
  unrealizedPnl: number
  realizedPnl: number
  openPosition: PaperPosition | null
  stats: {
    totalTrades: number
    wins: number
    losses: number
    winRate: number | null
    avgPnl: number | null
    bestTrade: number | null
    worstTrade: number | null
    returnPct: number
  }
  trades: PaperTradeRow[]
  equityCurve: { time: number; equity: number; price: number }[]
  config: typeof PAPER_CONFIG
  updatedAt: number
  lastTickAt: number | null
}

export type PaperEvent = { type: "opened" | "closed" | "signal" | "info"; title: string; detail: string }
export type PaperTickResult = {
  state: PaperState
  events: PaperEvent[]
  notifications: (NotificationResult & { title: string })[]
  source: "coinbase" | "database"
}

type AccountRow = { starting_cash: number; cash: number; position: string | null; updated_at: number }

function ensureAccount() {
  getDb()
    .prepare(
      "INSERT OR IGNORE INTO paper_account (id, starting_cash, cash, position, updated_at) VALUES (1, ?, ?, NULL, ?)",
    )
    .run(PAPER_CONFIG.startingCash, PAPER_CONFIG.startingCash, Date.now())
}

function parsePosition(raw: string | null): PaperPosition | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as PaperPosition
  } catch {
    return null
  }
}

function unrealized(position: PaperPosition | null, price: number): number {
  if (!position) return 0
  const dir = position.side === "long" ? 1 : -1
  return dir * (price - position.entry) * position.qty
}

export function readPaperState(markPrice?: number | null): PaperState {
  ensureAccount()
  const db = getDb()
  const account = db.prepare("SELECT starting_cash, cash, position, updated_at FROM paper_account WHERE id = 1").get() as AccountRow
  const position = parsePosition(account.position)
  const lastPriceRow = db
    .prepare("SELECT price FROM paper_equity ORDER BY time DESC LIMIT 1")
    .get() as { price: number } | undefined
  const fallbackPrice = (() => {
    try {
      const snap = getMarketSnapshot()
      return snap.livePrice ?? snap.price
    } catch {
      return lastPriceRow?.price ?? 0
    }
  })()
  const price = markPrice && markPrice > 0 ? markPrice : fallbackPrice
  const openPnl = unrealized(position, price)
  const trades = db
    .prepare(
      `SELECT id, opened_at, closed_at, side, qty, entry, exit, stop, target, fee, pnl, pnl_pct, grade, confidence, reason, exit_reason
       FROM paper_trades ORDER BY id DESC LIMIT 80`,
    )
    .all() as PaperTradeRow[]
  const closed = trades.filter((t) => t.closed_at !== null)
  const wins = closed.filter((t) => (t.pnl ?? 0) > 0)
  const losses = closed.filter((t) => (t.pnl ?? 0) <= 0)
  const pnls = closed.map((t) => t.pnl ?? 0)
  const realizedPnl = pnls.reduce((a, b) => a + b, 0)
  const equity = account.cash + openPnl
  const curve = (
    db
      .prepare("SELECT time, equity, price FROM paper_equity ORDER BY time DESC LIMIT 600")
      .all() as { time: number; equity: number; price: number }[]
  ).reverse()

  return {
    startingCash: account.starting_cash,
    cash: account.cash,
    equity,
    markPrice: price,
    unrealizedPnl: openPnl,
    realizedPnl,
    openPosition: position,
    stats: {
      totalTrades: closed.length,
      wins: wins.length,
      losses: losses.length,
      winRate: closed.length ? (wins.length / closed.length) * 100 : null,
      avgPnl: pnls.length ? pnls.reduce((a, b) => a + b, 0) / pnls.length : null,
      bestTrade: pnls.length ? Math.max(...pnls) : null,
      worstTrade: pnls.length ? Math.min(...pnls) : null,
      returnPct: ((equity - account.starting_cash) / account.starting_cash) * 100,
    },
    trades,
    equityCurve: curve,
    config: PAPER_CONFIG,
    updatedAt: account.updated_at,
    lastTickAt: getSetting("paper_last_tick_at") ? Number(getSetting("paper_last_tick_at")) : null,
  }
}

export function evaluateEntry(snapshot: MarketSnapshot) {
  const conf = snapshot.confluence
  const pred = snapshot.prediction
  const side = conf.direction
  if (side === "neutral" || !conf.plan) return { qualifies: false as const, reason: "No directional confluence" }
  const mlAgrees = side === "long" ? pred.direction === "up" : pred.direction === "down"
  if (!mlAgrees) return { qualifies: false as const, reason: "XGBoost direction does not confirm" }
  if (conf.grade !== "A" && conf.grade !== "B")
    return { qualifies: false as const, reason: `Grade ${conf.grade} is below B` }
  const minConfidence = Number(getSetting("paper_min_confidence") ?? PAPER_CONFIG.minConfidence)
  if (conf.confidence < minConfidence)
    return { qualifies: false as const, reason: `Confluence score ${conf.confidence} below ${minConfidence}` }
  return { qualifies: true as const, side, plan: conf.plan, confidence: conf.confidence, grade: conf.grade }
}

function minutesSince(ms: number | null) {
  return ms === null ? null : (Date.now() - ms) / 60000
}

export async function tickPaper(): Promise<PaperTickResult> {
  ensureAccount()
  const db = getDb()
  const nowMs = Date.now()
  let price: number
  let source: PaperTickResult["source"] = "coinbase"
  try {
    price = await fetchTickerPrice()
  } catch {
    const snap = getMarketSnapshot()
    price = snap.livePrice ?? snap.price
    source = "database"
  }
  const snapshot = getMarketSnapshot()
  const events: PaperEvent[] = []
  const outbox: NotificationInput[] = []
  const settings = getNotificationSettings()

  const tx = db.transaction(() => {
    const account = db
      .prepare("SELECT starting_cash, cash, position, updated_at FROM paper_account WHERE id = 1")
      .get() as AccountRow
    let cash = account.cash
    let position = parsePosition(account.position)
    let lastCloseAt = getSetting("paper_last_close_at") ? Number(getSetting("paper_last_close_at")) : null

    if (position) {
      const pos = position
      const dir = pos.side === "long" ? 1 : -1
      const stopHit = dir === 1 ? price <= pos.stop : price >= pos.stop
      const targetHit = dir === 1 ? price >= pos.target : price <= pos.target
      const heldMs = nowMs - pos.openedAt
      const timeStop = heldMs >= PAPER_CONFIG.timeStopHours * 3600_000
      const opposite =
        snapshot.confluence.direction !== "neutral" &&
        snapshot.confluence.direction !== pos.side &&
        (snapshot.confluence.grade === "A" || snapshot.confluence.grade === "B") &&
        snapshot.confluence.confidence >= 60 &&
        (pos.side === "long"
          ? snapshot.prediction.direction === "down"
          : snapshot.prediction.direction === "up")

      let exit: { price: number; reason: string } | null = null
      if (stopHit) exit = { price, reason: "Stop loss" }
      else if (targetHit) exit = { price: pos.target, reason: "Target hit" }
      else if (timeStop) exit = { price, reason: "Time stop (96h)" }
      else if (opposite) exit = { price, reason: "Opposite A/B signal" }

      if (exit) {
        const gross = dir * (exit.price - pos.entry) * pos.qty
        const exitFee = exit.price * pos.qty * PAPER_CONFIG.feeRate
        const net = gross - pos.entryFee - exitFee
        const totalFee = pos.entryFee + exitFee
        cash += gross - exitFee
        db.prepare(
          `UPDATE paper_trades SET closed_at = ?, exit = ?, fee = ?, pnl = ?, pnl_pct = ?, exit_reason = ? WHERE id = ?`,
        ).run(nowMs, exit.price, totalFee, net, (net / (pos.entry * pos.qty)) * 100, exit.reason, pos.tradeId)
        const sign = net >= 0 ? "+" : "−"
        const title = `Paper ${pos.side.toUpperCase()} closed ${sign}$${Math.abs(net).toFixed(2)} (${sign}${Math.abs((net / (pos.entry * pos.qty)) * 100).toFixed(2)}%)`
        const detail = `${exit.reason} at $${exit.price.toLocaleString("en-US", { maximumFractionDigits: 0 })} · entry $${pos.entry.toLocaleString("en-US", { maximumFractionDigits: 0 })} · ${pos.qty.toFixed(5)} BTC`
        events.push({ type: "closed", title, detail })
        if (settings.notifyTrades) {
          outbox.push({
            title: `Paper trade closed: ${sign}$${Math.abs(net).toFixed(2)}`,
            body: `${title}\n${detail}\nEquity: $${(cash + unrealized(null, price)).toFixed(2)}`,
            kind: "trade",
            priority: 4,
            tags: [net >= 0 ? "white_check_mark" : "warning"],
          })
        }
        position = null
        lastCloseAt = nowMs
        setSetting("paper_last_close_at", String(nowMs))
      }
    }

    const cooldownOk =
      lastCloseAt === null || nowMs - lastCloseAt >= PAPER_CONFIG.cooldownMinutes * 60_000

    if (!position && cooldownOk) {
      const evaluation = evaluateEntry(snapshot)
      if (evaluation.qualifies) {
        const { side, plan } = evaluation
        const dir = side === "long" ? 1 : -1
        const fill = price * (1 + dir * PAPER_CONFIG.slippage)
        const stopDistance = Math.abs(plan.entry - plan.stop)
        const targetDistance = Math.abs(plan.target1 - plan.entry)
        const stop = fill - dir * stopDistance
        const target = fill + dir * targetDistance
        const equity = cash
        let qty = (equity * PAPER_CONFIG.riskPct) / stopDistance
        qty = Math.min(qty, (equity * PAPER_CONFIG.maxNotionalX) / fill)
        if (qty > 0 && stopDistance > 0 && Number.isFinite(qty)) {
          const notional = qty * fill
          const entryFee = notional * PAPER_CONFIG.feeRate
          const mlProb = side === "long" ? snapshot.prediction.probabilities.up : snapshot.prediction.probabilities.down
          const info = db
            .prepare(
              `INSERT INTO paper_trades (opened_at, side, qty, entry, stop, target, fee, grade, confidence, reason)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              nowMs,
              side,
              qty,
              fill,
              stop,
              target,
              entryFee,
              evaluation.grade,
              evaluation.confidence,
              snapshot.confluence.summary,
            )
          cash -= entryFee
          position = {
            tradeId: Number(info.lastInsertRowid),
            side,
            qty,
            entry: fill,
            stop,
            target,
            openedAt: nowMs,
            grade: evaluation.grade,
            confidence: evaluation.confidence,
            mlProb,
            modelDirection: snapshot.prediction.direction,
            entryBarTime: snapshot.lastCandleTime,
            entryFee,
            notional,
            stopBasis: plan.stopBasis,
            targetBasis: plan.targetBasis,
          }
          const title = `Paper ${side.toUpperCase()} opened · ${evaluation.grade}-grade`
          const detail = `${qty.toFixed(5)} BTC @ $${fill.toLocaleString("en-US", { maximumFractionDigits: 0 })} · stop $${stop.toLocaleString("en-US", { maximumFractionDigits: 0 })} · target $${target.toLocaleString("en-US", { maximumFractionDigits: 0 })} · score ${evaluation.confidence}, model ${(mlProb * 100).toFixed(0)}%`
          events.push({ type: "opened", title, detail })
          if (settings.notifyTrades) {
            outbox.push({
              title: `Paper trade opened: ${side.toUpperCase()} BTC-USD`,
              body: `${title}\n${detail}`,
              kind: "trade",
              priority: 4,
              tags: [side === "long" ? "chart_with_upwards_trend" : "chart_with_downwards_trend"],
            })
          }
        }
      }
    }

    // New A/B signal alert (gated by the same rules used for entries).
    const evaluation = evaluateEntry(snapshot)
    const signalKey = `${snapshot.lastCandleTime}:${snapshot.confluence.direction}:${snapshot.confluence.grade}`
    const minGradeOk =
      settings.minGrade === "A" ? snapshot.confluence.grade === "A" : true
    if (
      settings.notifySignals &&
      minGradeOk &&
      evaluation.qualifies &&
      getSetting("paper_last_signal_key") !== signalKey
    ) {
      setSetting("paper_last_signal_key", signalKey)
      const plan = evaluation.plan
      outbox.push({
        title: `BTC signal: ${evaluation.side.toUpperCase()} (${evaluation.grade}-grade, ${evaluation.confidence}/100)`,
        body: `XGBoost 48h: ${(evaluation.side === "long" ? snapshot.prediction.probabilities.up : snapshot.prediction.probabilities.down) * 100}% ${evaluation.side}.\nEntry ~$${plan.entry.toFixed(0)} · stop $${plan.stop.toFixed(0)} · target $${plan.target1.toFixed(0)} (R:R ${plan.riskReward.toFixed(2)}).\n${snapshot.confluence.summary}`,
        kind: "signal",
        priority: 3,
        tags: [evaluation.side === "long" ? "chart_with_upwards_trend" : "chart_with_downwards_trend"],
      })
      events.push({
        type: "signal",
        title: `${evaluation.side === "long" ? "LONG" : "SHORT"} ${evaluation.grade}-grade setup confirmed by model`,
        detail: `Score ${evaluation.confidence}/100 · plan R:R ${evaluation.plan.riskReward.toFixed(2)}`,
      })
    }

    const equity = cash + unrealized(position, price)
    db.prepare(
      "UPDATE paper_account SET cash = ?, position = ?, updated_at = ? WHERE id = 1",
    ).run(cash, position ? JSON.stringify(position) : null, nowMs)
    const bucket = Math.floor(nowMs / 60000) * 60
    db.prepare(
      `INSERT INTO paper_equity (time, equity, price) VALUES (?, ?, ?)
       ON CONFLICT(time) DO UPDATE SET equity = excluded.equity, price = excluded.price`,
    ).run(bucket, equity, price)
    setSetting("paper_last_tick_at", String(nowMs))
  })

  tx()

  const notifications: PaperTickResult["notifications"] = []
  for (const message of outbox) {
    const result = await sendPhoneNotification(message)
    notifications.push({ ...result, title: message.title })
  }

  return { state: readPaperState(price), events, notifications, source }
}

export function getPaperDiagnostics() {
  return {
    lastCloseMinutesAgo: minutesSince(
      getSetting("paper_last_close_at") ? Number(getSetting("paper_last_close_at")) : null,
    ),
    lastTickMinutesAgo: minutesSince(
      getSetting("paper_last_tick_at") ? Number(getSetting("paper_last_tick_at")) : null,
    ),
  }
}
