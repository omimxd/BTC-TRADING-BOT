"use client"

import { useMemo, useState } from "react"
import useSWR from "swr"
import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { RefreshCw, Play } from "lucide-react"
import type { BacktestReport, BacktestResult } from "@/lib/quant/backtest"
import { Panel, Tag, fmtNum, fmtPct, fmtPrice, fmtSignedUsd, fmtTime, fmtUsd, type Tone } from "./ui"

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok) throw new Error(payload?.error ?? `Request failed (${response.status})`)
  return payload as BacktestReport
}

type StrategyKey = "ruleAll" | "ruleOos" | "ml" | "combined"

const STRATEGIES: { key: StrategyKey; label: string; hint: string }[] = [
  { key: "combined", label: "Rules + XGBoost", hint: "Agreement only · out-of-sample" },
  { key: "ml", label: "XGBoost only", hint: "Model signal · out-of-sample" },
  { key: "ruleOos", label: "Rules only (OOS)", hint: "Technical score · out-of-sample" },
  { key: "ruleAll", label: "Rules (full history)", hint: "Technical score · 5 years" },
]

function pick(report: BacktestReport, key: StrategyKey): BacktestResult {
  if (key === "ruleAll") return report.rule
  if (key === "ruleOos") return report.oos.rule
  if (key === "ml") return report.oos.ml
  return report.oos.combined
}

function resultTone(result: BacktestResult): Tone {
  const ret = result.metrics.totalReturnPct
  return ret > 0 ? "long" : ret < 0 ? "short" : "neutral"
}

export function BacktestPanel() {
  const { data, error, isLoading, mutate } = useSWR<BacktestReport>("/api/backtest", fetcher, {
    revalidateOnFocus: false,
  })
  const [selected, setSelected] = useState<StrategyKey>("combined")
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)

  const runBacktest = async () => {
    setRunning(true)
    setRunError(null)
    try {
      const response = await fetch("/api/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload?.error ?? "Backtest failed")
      await mutate(payload as BacktestReport, { revalidate: false })
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Backtest failed")
    } finally {
      setRunning(false)
    }
  }

  const result = data ? pick(data, selected) : null
  const chartData = useMemo(
    () =>
      (result?.equityCurve ?? []).map((p) => ({
        ...p,
        label: fmtTime(p.time, { date: true }),
      })),
    [result],
  )
  const yDomain = useMemo<[number, number]>(() => {
    if (!chartData.length) return [0, 1]
    const values = chartData.map((p) => p.equity)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = Math.max((max - min) * 0.08, max * 0.01)
    return [Math.max(0, min - pad), max + pad]
  }, [chartData])

  return (
    <Panel
      id="backtest"
      kicker="BACKTESTING ENGINE · 1H · 5 YEARS"
      title="Strategy backtests"
      subtitle={
        data
          ? `Out-of-sample window ${fmtTime(data.oos.from)} → ${fmtTime(data.oos.to)} UTC (${data.oos.bars.toLocaleString("en-US")} bars). Fees ${(data.config.feeRate * 100).toFixed(2)}% + ${(data.config.slippage * 100).toFixed(2)}% slippage per side.`
          : "Loading backtest report…"
      }
      action={
        <button className="qt-button" type="button" onClick={runBacktest} disabled={running}>
          {running ? <RefreshCw aria-hidden="true" className="qt-spin" /> : <Play aria-hidden="true" />}
          {running ? "Running…" : "Run backtest"}
        </button>
      }
      className="qt-backtest-panel"
    >
      {error && <div className="qt-banner is-error" role="alert">{error instanceof Error ? error.message : "Unable to load backtest"}</div>}
      {runError && <div className="qt-banner is-error" role="alert">{runError}</div>}
      {isLoading && !data && <p className="qt-empty-line">Running the first backtest (about a second)…</p>}

      {data && result && (
        <>
          <div className="qt-strategy-grid" role="tablist" aria-label="Backtest strategy">
            {STRATEGIES.map((strategy) => {
              const r = pick(data, strategy.key)
              const active = selected === strategy.key
              return (
                <button
                  key={strategy.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`qt-strategy-card ${active ? "is-active" : ""}`}
                  onClick={() => setSelected(strategy.key)}
                >
                  <span className="qt-strategy-name">{strategy.label}</span>
                  <strong className={r.metrics.totalReturnPct >= 0 ? "qt-long-text" : "qt-short-text"}>
                    {fmtPct(r.metrics.totalReturnPct)}
                  </strong>
                  <span className="qt-strategy-meta">
                    {r.metrics.trades} trades · {r.metrics.winRate === null ? "—" : `${r.metrics.winRate.toFixed(0)}%`} win · DD {r.metrics.maxDrawdownPct.toFixed(1)}%
                  </span>
                  <span className="qt-strategy-hint">{strategy.hint}</span>
                </button>
              )
            })}
          </div>

          <div className="qt-bt-layout">
            <div className="qt-bt-chart">
              <div className="qt-bt-chart-head">
                <div>
                  <h3 className="qt-subhead">{result.name}</h3>
                  <p className="qt-fineprint">{result.description}</p>
                </div>
                <Tag tone={resultTone(result)}>{fmtPct(result.metrics.totalReturnPct)}</Tag>
              </div>
              <div className="qt-chart-wrap">
                <ResponsiveContainer width="100%" height={230}>
                  <LineChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="rgb(237 242 243 / 6%)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={48} />
                    <YAxis
                      domain={yDomain}
                      orientation="right"
                      tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      tickFormatter={(value: number) => `$${Math.round(value).toLocaleString("en-US")}`}
                    />
                    <Tooltip
                      contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 11 }}
                      labelStyle={{ color: "var(--muted-foreground)" }}
                      formatter={(value: unknown) => [fmtUsd(Number(value), 0), "Equity"] as [string, string]}
                    />
                    <Line type="monotone" dataKey="equity" stroke="var(--accent)" strokeWidth={1.8} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="qt-chart-foot">
                <span>Starts at {fmtUsd(result.metrics.startingEquity, 0)} · ends at {fmtUsd(result.metrics.finalEquity, 0)}</span>
                <span>Buy &amp; hold over the same window: {fmtPct(result.metrics.buyHoldReturnPct)}</span>
              </div>
            </div>

            <div className="qt-bt-stats">
              <div><span>Total return</span><strong className={result.metrics.totalReturnPct >= 0 ? "qt-long-text" : "qt-short-text"}>{fmtPct(result.metrics.totalReturnPct)}</strong></div>
              <div><span>Buy &amp; hold</span><strong>{fmtPct(result.metrics.buyHoldReturnPct)}</strong></div>
              <div><span>Trades</span><strong>{result.metrics.trades.toLocaleString("en-US")}</strong></div>
              <div><span>Win rate</span><strong>{result.metrics.winRate === null ? "—" : `${result.metrics.winRate.toFixed(1)}%`}</strong></div>
              <div><span>Profit factor</span><strong>{result.metrics.profitFactor === null ? "∞ (no losses)" : fmtNum(result.metrics.profitFactor, 2)}</strong></div>
              <div><span>Max drawdown</span><strong className="qt-short-text">−{result.metrics.maxDrawdownPct.toFixed(2)}%</strong></div>
              <div><span>Sharpe (annualised)</span><strong>{fmtNum(result.metrics.sharpe, 2)}</strong></div>
              <div><span>Avg trade</span><strong>{result.metrics.avgTradePct === null ? "—" : fmtPct(result.metrics.avgTradePct, 3)}</strong></div>
              <div><span>Avg hold</span><strong>{result.metrics.avgHoldBars === null ? "—" : `${result.metrics.avgHoldBars.toFixed(1)}h`}</strong></div>
              <div><span>Fees paid</span><strong>{fmtUsd(result.metrics.feesPaid, 2)}</strong></div>
            </div>
          </div>

          <div className="qt-bt-trades">
            <h3 className="qt-subhead">Most recent trades · {result.name}</h3>
            {!result.trades.length ? (
              <p className="qt-empty-line">No trades were triggered under this configuration.</p>
            ) : (
              <div className="qt-table-wrap">
                <table className="qt-table qt-compact-table">
                  <caption className="sr-only">Most recent backtest trades</caption>
                  <thead>
                    <tr>
                      <th scope="col">Side</th>
                      <th scope="col">Entry time</th>
                      <th scope="col">Entry</th>
                      <th scope="col">Exit</th>
                      <th scope="col">Held</th>
                      <th scope="col">P&amp;L</th>
                      <th scope="col">Exit reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...result.trades].slice(-8).reverse().map((trade, index) => (
                      <tr key={`${trade.entryTime}-${index}`}>
                        <td>
                          <Tag tone={trade.side === "long" ? "long" : "short"}>{trade.side.toUpperCase()}</Tag>
                        </td>
                        <td className="qt-mono">{fmtTime(trade.entryTime)}</td>
                        <td className="qt-mono">{fmtPrice(trade.entry)}</td>
                        <td className="qt-mono">{fmtPrice(trade.exit)}</td>
                        <td className="qt-mono">{trade.barsHeld}h</td>
                        <td className={`qt-mono ${trade.pnl >= 0 ? "qt-long-text" : "qt-short-text"}`}>
                          {fmtSignedUsd(trade.pnl, 2)} <span className="qt-muted">({fmtPct(trade.pnlPct, 2)})</span>
                        </td>
                        <td>{trade.exitReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <ul className="qt-notes">
            {data.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
            <li>
              Config: risk {(data.config.riskPct * 100).toFixed(1)}% equity per trade · stop {data.config.stopAtr} ATR · target{" "}
              {data.config.targetAtr} ATR · time stop {data.config.timeStopBars}h · cooldown {data.config.cooldownBars}h · rule
              score ≥ {data.config.minRuleScore} with {data.config.minScoreDiff}-point lead · model threshold{" "}
              {(data.config.mlThreshold * 100).toFixed(0)}%.
            </li>
          </ul>
        </>
      )}
    </Panel>
  )
}
