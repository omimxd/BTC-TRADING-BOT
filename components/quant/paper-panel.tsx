"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import useSWR from "swr"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Pause, Play, RefreshCw } from "lucide-react"
import type { MarketSnapshot } from "@/lib/quant/engine"
import type { PaperEvent, PaperState, PaperTickResult } from "@/lib/quant/paper"
import { Dot, Panel, Tag, fmtPct, fmtPrice, fmtProb, fmtSignedUsd, fmtTime, fmtUsd } from "./ui"

type PaperResponse = { state: PaperState }

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok) throw new Error(payload?.error ?? `Request failed (${response.status})`)
  return payload as PaperResponse
}

type SessionEvent = PaperEvent & { at: number }

export function PaperPanel({ snapshot }: { snapshot: MarketSnapshot | null }) {
  const { data, error, mutate } = useSWR<PaperResponse>("/api/paper", fetcher, { refreshInterval: 60_000 })
  const [autoTick, setAutoTick] = useState(true)
  const [ticking, setTicking] = useState(false)
  const [tickError, setTickError] = useState<string | null>(null)
  const [events, setEvents] = useState<SessionEvent[]>([])
  const [pushInfo, setPushInfo] = useState<string | null>(null)
  const tickingRef = useRef(false)

  const tick = useCallback(async () => {
    if (tickingRef.current) return
    tickingRef.current = true
    setTicking(true)
    setTickError(null)
    try {
      const response = await fetch("/api/paper", { method: "POST" })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload?.error ?? "Paper tick failed")
      const result = payload as PaperTickResult
      await mutate({ state: result.state }, { revalidate: false })
      if (result.events.length) {
        const now = Date.now()
        setEvents((prev) => [...result.events.map((event) => ({ ...event, at: now })), ...prev].slice(0, 6))
      }
      if (result.notifications.length) {
        const sent = result.notifications.filter((n) => n.ok).length
        const failed = result.notifications.filter((n) => !n.ok)
        setPushInfo(
          sent > 0
            ? `${sent} phone push${sent > 1 ? "es" : ""} sent via ntfy.`
            : `Phone push skipped: ${failed[0]?.error ?? "notifications not configured"}.`,
        )
      } else {
        setPushInfo(null)
      }
      if (result.source === "database") {
        setTickError("Coinbase ticker was unreachable — marked at the last stored price instead.")
      }
    } catch (err) {
      setTickError(err instanceof Error ? err.message : "Paper tick failed")
    } finally {
      tickingRef.current = false
      setTicking(false)
    }
  }, [mutate])

  useEffect(() => {
    if (!autoTick) return
    void tick()
    const id = window.setInterval(() => void tick(), 30_000)
    return () => window.clearInterval(id)
  }, [autoTick, tick])

  const state = data?.state
  const position = state?.openPosition ?? null
  const chartData = (state?.equityCurve ?? []).map((p) => ({
    ...p,
    label: fmtTime(p.time, { date: true }),
  }))
  const yDomain: [number, number] = (() => {
    if (!chartData.length) return [0, 1]
    const values = chartData.map((p) => p.equity)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = Math.max((max - min) * 0.15, state?.startingCash ? state.startingCash * 0.001 : 1)
    return [min - pad, max + pad]
  })()

  const gate = (() => {
    if (!snapshot) return null
    const conf = snapshot.confluence
    const pred = snapshot.prediction
    const side = conf.direction
    const directional = side !== "neutral" && conf.plan !== null
    const mlAgrees = side === "long" ? pred.direction === "up" : side === "short" ? pred.direction === "down" : false
    const gradeOk = conf.grade === "A" || conf.grade === "B"
    const minConfidence = state?.config.minConfidence ?? 58
    const scoreOk = conf.confidence >= minConfidence
    const ready = directional && gradeOk && mlAgrees && scoreOk
    return { side, directional, mlAgrees, gradeOk, scoreOk, ready, conf, pred, minConfidence }
  })()

  return (
    <Panel
      id="paper"
      kicker="LIVE PAPER TRADING"
      title="Paper account"
      subtitle="Simulated execution on live Coinbase BTC-USD prices. No exchange keys, no real orders."
      action={
        <div className="qt-button-row">
          <button
            type="button"
            className={`qt-button ${autoTick ? "is-on" : ""}`}
            onClick={() => setAutoTick((v) => !v)}
            aria-pressed={autoTick}
          >
            {autoTick ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            {autoTick ? "Auto-tick on" : "Auto-tick off"}
          </button>
          <button type="button" className="qt-button" onClick={() => void tick()} disabled={ticking}>
            <RefreshCw aria-hidden="true" className={ticking ? "qt-spin" : ""} />
            {ticking ? "Ticking…" : "Tick now"}
          </button>
        </div>
      }
      className="qt-paper-panel"
    >
      {error && <div className="qt-banner is-error" role="alert">{error instanceof Error ? error.message : "Unable to load paper account"}</div>}
      {tickError && <div className="qt-banner is-warn" role="status">{tickError}</div>}

      {!state ? (
        <p className="qt-empty-line">Loading paper account…</p>
      ) : (
        <>
          <div className="qt-stat-strip">
            <div>
              <span>Equity</span>
              <strong>{fmtUsd(state.equity, 2)}</strong>
            </div>
            <div>
              <span>Cash</span>
              <strong>{fmtUsd(state.cash, 2)}</strong>
            </div>
            <div>
              <span>Unrealised</span>
              <strong className={state.unrealizedPnl >= 0 ? "qt-long-text" : "qt-short-text"}>{fmtSignedUsd(state.unrealizedPnl, 2)}</strong>
            </div>
            <div>
              <span>Realised</span>
              <strong className={state.realizedPnl >= 0 ? "qt-long-text" : "qt-short-text"}>{fmtSignedUsd(state.realizedPnl, 2)}</strong>
            </div>
            <div>
              <span>Return</span>
              <strong className={state.stats.returnPct >= 0 ? "qt-long-text" : "qt-short-text"}>{fmtPct(state.stats.returnPct, 2)}</strong>
            </div>
            <div>
              <span>Closed trades</span>
              <strong>{state.stats.totalTrades}{state.stats.winRate !== null ? ` · ${state.stats.winRate.toFixed(0)}% win` : ""}</strong>
            </div>
          </div>

          <div className="qt-paper-grid">
            <div>
              {position ? (
                <div className={`qt-position qt-position-${position.side === "long" ? "long" : "short"}`}>
                  <div className="qt-position-head">
                    <div>
                      <span className="qt-kicker">OPEN POSITION</span>
                      <strong>
                        {position.side === "long" ? "LONG" : "SHORT"} {position.qty.toFixed(5)} BTC
                      </strong>
                    </div>
                    <div className="qt-position-pnl">
                      <span>Unrealised</span>
                      <strong className={state.unrealizedPnl >= 0 ? "qt-long-text" : "qt-short-text"}>
                        {fmtSignedUsd(state.unrealizedPnl, 2)}
                      </strong>
                    </div>
                  </div>
                  <div className="qt-position-grid">
                    <div><span>Entry</span><strong>{fmtPrice(position.entry)}</strong></div>
                    <div><span>Mark</span><strong>{fmtPrice(state.markPrice)}</strong></div>
                    <div><span>Stop</span><strong className="qt-short-text">{fmtPrice(position.stop)}</strong></div>
                    <div><span>Target</span><strong className="qt-long-text">{fmtPrice(position.target)}</strong></div>
                    <div><span>Notional</span><strong>{fmtUsd(position.notional, 0)}</strong></div>
                    <div><span>Grade / score</span><strong>{position.grade} · {position.confidence}</strong></div>
                  </div>
                  <div className="qt-position-progress" aria-hidden="true">
                    <span
                      className="qt-position-fill"
                      style={{
                        width: `${Math.max(
                          2,
                          Math.min(
                            100,
                            position.side === "long"
                              ? ((state.markPrice - position.stop) / (position.target - position.stop)) * 100
                              : ((position.stop - state.markPrice) / (position.stop - position.target)) * 100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="qt-position-foot">
                    <span>Opened {fmtTime(Math.floor(position.openedAt / 1000))} UTC · model {position.modelDirection} {fmtProb(position.mlProb)}</span>
                    <span>Time stop {state.config.timeStopHours}h · stop basis {position.stopBasis}</span>
                  </div>
                </div>
              ) : (
                <div className="qt-gate">
                  <h3 className="qt-subhead">Entry checklist</h3>
                  <ul className="qt-checklist">
                    <li>
                      <Dot tone={gate?.directional && gate?.gradeOk ? "long" : "neutral"} />
                      <span>
                        Confluence A/B-grade direction —{" "}
                        <strong>
                          {gate ? (gate.directional ? `${gate.side.toUpperCase()} ${gate.conf.grade}-grade (${gate.conf.confidence}/100)` : `stand aside (${gate.conf.confidence}/100)`) : "waiting for snapshot"}
                        </strong>
                      </span>
                    </li>
                    <li>
                      <Dot tone={gate?.scoreOk ? "long" : "neutral"} />
                      <span>
                        Confluence score ≥ {gate?.minConfidence ?? state.config.minConfidence} —{" "}
                        <strong>{gate ? `${gate.conf.confidence}/100` : "—"}</strong>
                      </span>
                    </li>
                    <li>
                      <Dot tone={gate?.mlAgrees ? "long" : "neutral"} />
                      <span>
                        XGBoost 48h confirms direction —{" "}
                        <strong>
                          {gate
                            ? `${gate.pred.direction} ${fmtProb(gate.pred.confidence)}`
                            : "—"}
                        </strong>
                      </span>
                    </li>
                    <li>
                      <Dot tone="long" />
                      <span>
                        Flat account &amp; 60m cooldown after last exit — <strong>flat</strong>
                      </span>
                    </li>
                  </ul>
                  <p className="qt-fineprint">
                    {gate?.ready
                      ? "All gates pass — the next tick opens a paper position sized to risk 1% of equity at the structural stop."
                      : "No trade yet. Entries fire only when every gate passes at tick time; otherwise the engine keeps marking equity."}
                  </p>
                </div>
              )}

              <div className="qt-paper-chart">
                <h3 className="qt-subhead">Equity curve</h3>
                {chartData.length < 2 ? (
                  <p className="qt-empty-line">Equity points are recorded on each tick (one per minute) — the curve appears after a couple of ticks.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={150}>
                    <AreaChart data={chartData} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke="rgb(237 242 243 / 6%)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={48} />
                      <YAxis
                        domain={yDomain}
                        orientation="right"
                        tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        width={58}
                        tickFormatter={(value: number) => `$${Math.round(value).toLocaleString("en-US")}`}
                      />
                      <Tooltip
                        contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 11 }}
                        labelStyle={{ color: "var(--muted-foreground)" }}
                        formatter={(value: unknown) => [fmtUsd(Number(value), 2), "Equity"] as [string, string]}
                      />
                      <Area type="monotone" dataKey="equity" stroke="var(--accent)" strokeWidth={1.6} fill="var(--accent)" fillOpacity={0.1} isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div>
              <h3 className="qt-subhead">Recent paper trades</h3>
              {!state.trades.length ? (
                <p className="qt-empty-line">No paper trades yet. The engine will log entries, exits, fees and P&amp;L here.</p>
              ) : (
                <div className="qt-table-wrap">
                  <table className="qt-table qt-compact-table">
                    <caption className="sr-only">Recent paper trades</caption>
                    <thead>
                      <tr>
                        <th scope="col">Side</th>
                        <th scope="col">Opened</th>
                        <th scope="col">Entry</th>
                        <th scope="col">Exit</th>
                        <th scope="col">P&amp;L</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.trades.slice(0, 7).map((trade) => (
                        <tr key={trade.id}>
                          <td><Tag tone={trade.side === "long" ? "long" : "short"}>{trade.side.toUpperCase()}</Tag></td>
                          <td className="qt-mono">{fmtTime(Math.floor(trade.opened_at / 1000))}</td>
                          <td className="qt-mono">{fmtPrice(trade.entry)}</td>
                          <td className="qt-mono">{trade.exit === null ? "—" : fmtPrice(trade.exit)}</td>
                          <td className={`qt-mono ${(trade.pnl ?? 0) >= 0 ? "qt-long-text" : "qt-short-text"}`}>
                            {trade.pnl === null ? "open" : `${fmtSignedUsd(trade.pnl, 2)} (${fmtPct(trade.pnl_pct ?? 0, 2)})`}
                          </td>
                          <td>{trade.closed_at === null ? "Open" : trade.exit_reason ?? "Closed"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h3 className="qt-subhead">Session activity</h3>
              {events.length === 0 ? (
                <p className="qt-empty-line">No entries or exits this session.</p>
              ) : (
                <ul className="qt-event-list">
                  {events.map((event, index) => (
                    <li key={`${event.at}-${index}`}>
                      <Dot tone={event.type === "opened" ? "long" : event.type === "closed" ? "short" : "neutral"} />
                      <div>
                        <strong>{event.title}</strong>
                        <span>{event.detail} · {fmtTime(Math.floor(event.at / 1000), { seconds: true })} UTC</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {pushInfo && <p className="qt-fineprint">{pushInfo}</p>}
            </div>
          </div>

          <p className="qt-fineprint">
            Rules: risk {(state.config.riskPct * 100).toFixed(1)}% of equity per trade, max {(state.config.maxNotionalX * 100).toFixed(0)}% notional, {(state.config.feeRate * 100).toFixed(2)}% taker fee + {(state.config.slippage * 100).toFixed(2)}% slippage, structural stop and target from the confluence plan, {state.config.timeStopHours}h time stop, {state.config.cooldownMinutes}m cooldown. Last tick:{" "}
            {state.lastTickAt ? `${fmtTime(Math.floor(state.lastTickAt / 1000), { seconds: true })} UTC` : "not yet"}.
          </p>
        </>
      )}
    </Panel>
  )
}
