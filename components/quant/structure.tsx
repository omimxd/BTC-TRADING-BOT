"use client"

import { useMemo } from "react"
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import type { MarketSnapshot, PublicTimeframeAnalysis } from "@/lib/quant/engine"
import type { TimeframeAnalysis } from "@/lib/quant/analysis"
import type { FairValueGap, LiquidityPool } from "@/lib/quant/indicators"
import { Panel, Tag, fmtNum, fmtPrice, fmtTime, toneFromDirection, type Tone } from "./ui"

const FRAME_ORDER: ("15m" | "1h" | "4h")[] = ["4h", "1h", "15m"]

function structureText(analysis: TimeframeAnalysis | PublicTimeframeAnalysis) {
  const hh = analysis.structure.higherHighs ? "HH" : "LH"
  const hl = analysis.structure.higherLows ? "HL" : "LL"
  return `${hh} · ${hl}`
}

export function MtfMatrix({ analyses }: { analyses: MarketSnapshot["analyses"] }) {
  return (
    <Panel
      kicker="MULTI-TIMEFRAME ANALYSIS"
      title="Timeframe alignment"
      subtitle="Same indicator stack on 4h, 1h and 15m. Bias score combines EMA structure, RSI, MACD and swing progression."
      className="qt-mtf-panel"
    >
      <div className="qt-table-wrap">
        <table className="qt-table qt-mtf-table">
          <caption className="sr-only">Multi-timeframe analysis for BTC/USD across 4h, 1h and 15m</caption>
          <thead>
            <tr>
              <th scope="col">Frame</th>
              <th scope="col">Bias</th>
              <th scope="col">Trend</th>
              <th scope="col">RSI (14)</th>
              <th scope="col">MACD</th>
              <th scope="col">ATR / RVOL</th>
              <th scope="col">Structure</th>
              <th scope="col">FVG / iFVG</th>
              <th scope="col">Liquidity</th>
            </tr>
          </thead>
          <tbody>
            {FRAME_ORDER.map((tf) => {
              const a = analyses[tf]
              const tone = toneFromDirection(a.bias)
              const fvgCount = (state: FairValueGap["state"]) => a.fvgs.filter((g) => g.state === state).length
              const above = a.liquidity.openAbove
              const below = a.liquidity.openBelow
              const sweep = a.liquidity.recentSweeps[0]
              return (
                <tr key={tf}>
                  <th scope="row" className="qt-tf-cell">
                    {tf}
                  </th>
                  <td>
                    <div className="qt-cell-stack">
                      <Tag tone={tone}>{a.bias.toUpperCase()}</Tag>
                      <span className="qt-mono">{a.biasScore > 0 ? "+" : ""}{a.biasScore}</span>
                    </div>
                  </td>
                  <td>
                    <div className="qt-cell-stack">
                      <strong>{a.trend}</strong>
                      <span className="qt-muted">
                        EMA {a.ema.stack} · {a.ema.priceAboveE200 === null ? "n/a" : a.ema.priceAboveE200 ? "above 200" : "below 200"}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="qt-cell-stack">
                      <strong className="qt-mono">{a.momentum.rsi === null ? "—" : fmtNum(a.momentum.rsi, 1)}</strong>
                      <span className="qt-muted">{a.momentum.rsiZone}</span>
                    </div>
                  </td>
                  <td>
                    <div className="qt-cell-stack">
                      <strong>{a.momentum.macdState.replace("-", " ")}</strong>
                      <span className="qt-muted qt-mono">
                        hist {a.momentum.macdHist === null ? "—" : `${a.momentum.macdHist >= 0 ? "+" : "−"}$${Math.abs(a.momentum.macdHist).toFixed(1)}`}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="qt-cell-stack">
                      <strong className="qt-mono">{a.volatility.atrPct === null ? "—" : `${fmtNum(a.volatility.atrPct, 2)}%`}</strong>
                      <span className="qt-muted qt-mono">RVOL {a.volume.rvol === null ? "—" : `${fmtNum(a.volume.rvol, 2)}×`}</span>
                    </div>
                  </td>
                  <td>
                    <div className="qt-cell-stack">
                      <strong className="qt-mono">{structureText(a)}</strong>
                      <span className="qt-muted">
                        {a.structure.lastSwingLow ? fmtPrice(a.structure.lastSwingLow) : "—"} / {a.structure.lastSwingHigh ? fmtPrice(a.structure.lastSwingHigh) : "—"}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="qt-cell-stack">
                      <strong className="qt-mono">
                        {fvgCount("open")} open · {fvgCount("tested")} tested
                      </strong>
                      <span className="qt-muted">{fvgCount("inverted")} inverted (iFVG)</span>
                    </div>
                  </td>
                  <td>
                    <div className="qt-cell-stack">
                      <span className="qt-mono">
                        ↑ {above ? fmtPrice(above.price) : "—"} · ↓ {below ? fmtPrice(below.price) : "—"}
                      </span>
                      <span className="qt-muted">
                        {sweep
                          ? `swept ${sweep.side} ${fmtPrice(sweep.price)}${sweep.reclaimed ? " · reclaimed" : ""}`
                          : "no recent sweep"}
                      </span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function zoneLabel(zone: FairValueGap) {
  if (zone.state === "inverted") return `iFVG ${zone.activeDirection === "bullish" ? "support" : "resistance"}`
  return `${zone.activeDirection === "bullish" ? "Bullish" : "Bearish"} FVG ${zone.state}`
}

function ZoneList({ zones }: { zones: FairValueGap[] }) {
  if (!zones.length) return <p className="qt-empty-line">No active FVG or iFVG zones inside the lookback window.</p>
  return (
    <ul className="qt-zone-list">
      {zones.map((zone) => {
        const tone: Tone = zone.activeDirection === "bullish" ? "long" : "short"
        return (
          <li key={zone.id}>
            <span className={`qt-zone-mark qt-zone-${tone}`} aria-hidden="true" />
            <div className="qt-zone-copy">
              <strong>
                {zoneLabel(zone)} · {fmtPrice(zone.bottom)}–{fmtPrice(zone.top)}
              </strong>
              <span>
                {fmtNum(zone.sizeAtr, 2)} ATR gap · {zone.distancePct >= 0 ? "+" : "−"}
                {Math.abs(zone.distancePct).toFixed(2)}% from price · formed {fmtTime(zone.formedAt)}
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function PoolList({ pools }: { pools: (LiquidityPool & { note?: string })[] }) {
  if (!pools.length) return <p className="qt-empty-line">No clustered swing pools nearby.</p>
  return (
    <ul className="qt-zone-list">
      {pools.map((pool, index) => (
        <li key={`${pool.side}-${pool.price}-${index}`}>
          <span className={`qt-zone-mark qt-zone-${pool.side === "high" ? "short" : "long"}`} aria-hidden="true" />
          <div className="qt-zone-copy">
            <strong>
              {pool.side === "high" ? "Resting highs / buy-side liquidity" : "Resting lows / sell-side liquidity"} ·{" "}
              {fmtPrice(pool.price)}
            </strong>
            <span>
              {pool.touches} swing touches · {fmtNum(Math.abs(pool.distancePct), 2)}% away
              {pool.swept
                ? ` · swept ${pool.sweptAt ? fmtTime(pool.sweptAt) : ""}${pool.reclaimed ? " · reclaimed" : ""}`
                : " · untapped"}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function StructureSection({ snapshot }: { snapshot: MarketSnapshot }) {
  const a1h = snapshot.analyses["1h"]
  const plan = snapshot.confluence.plan

  const chartData = useMemo(
    () =>
      snapshot.chart.map((point) => ({
        ...point,
        label: fmtTime(point.time, { date: true }),
      })),
    [snapshot.chart],
  )

  const activeZones = useMemo(
    () =>
      [...a1h.fvgs]
        .filter((g) => g.state === "open" || g.state === "tested" || g.state === "inverted")
        .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
        .slice(0, 7),
    [a1h.fvgs],
  )

  const chartZones = useMemo(() => {
    const support = activeZones.filter((z) => z.activeDirection === "bullish").slice(0, 2)
    const resistance = activeZones.filter((z) => z.activeDirection === "bearish").slice(0, 2)
    return [...support, ...resistance]
  }, [activeZones])

  const pools = useMemo(() => {
    const open = [...a1h.liquidity.pools].filter((p) => !p.swept).slice(0, 4)
    const swept = a1h.liquidity.recentSweeps.slice(0, 2)
    return [...open, ...swept].sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
  }, [a1h.liquidity])

  const profile = a1h.profile
  const profileRows = useMemo(() => {
    if (!profile) return []
    const maxVol = Math.max(...profile.bins.map((b) => b.volume))
    const merged: { low: number; high: number; volume: number; inVA: boolean }[] = []
    for (let i = 0; i < profile.bins.length; i += 2) {
      const a = profile.bins[i]
      const b = profile.bins[i + 1] ?? a
      merged.push({ low: a.low, high: b.high, volume: a.volume + b.volume, inVA: a.inValueArea || b.inValueArea })
    }
    return merged.reverse().map((bin) => ({
      ...bin,
      width: maxVol > 0 ? Math.max(3, (bin.volume / (maxVol * 2)) * 100) : 0,
      mid: (bin.low + bin.high) / 2,
    }))
  }, [profile])

  const yDomain = useMemo<[number, number]>(() => {
    const values: number[] = []
    for (const p of snapshot.chart) values.push(p.low, p.high)
    for (const z of chartZones) values.push(z.bottom, z.top)
    if (plan) values.push(plan.stop, plan.target1)
    if (profile) values.push(profile.val, profile.vah)
    if (!values.length) return [0, 1]
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = (max - min) * 0.04
    return [min - pad, max + pad]
  }, [snapshot.chart, chartZones, plan, profile])

  return (
    <div className="qt-structure-grid">
      <Panel
        kicker="MARKET STRUCTURE · 1H"
        title="Price, EMAs and liquidity map"
        subtitle="Last 7 days of closed 1h candles. Shaded bands are the nearest bullish and bearish FVG / iFVG zones; dashed lines are the published trade plan."
        className="qt-chart-panel"
      >
        <div className="qt-chart-legend" aria-hidden="true">
          <span><i className="qt-legend-line qt-legend-close" /> Close</span>
          <span><i className="qt-legend-line qt-legend-e13" /> EMA 13</span>
          <span><i className="qt-legend-line qt-legend-e34" /> EMA 34</span>
          <span><i className="qt-legend-line qt-legend-e200" /> EMA 200</span>
          <span><i className="qt-legend-box qt-legend-long" /> Bullish zone</span>
          <span><i className="qt-legend-box qt-legend-short" /> Bearish zone</span>
          <span><i className="qt-legend-line qt-legend-plan" /> Plan level</span>
        </div>
        <div className="qt-chart-wrap">
          <ResponsiveContainer width="100%" height={330}>
            <ComposedChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="rgb(237 242 243 / 6%)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                minTickGap={40}
              />
              <YAxis
                domain={yDomain}
                orientation="right"
                tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value: number) => `$${Math.round(value / 1000)}k`}
                width={46}
              />
              <Tooltip
                contentStyle={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  fontSize: 11,
                }}
                labelStyle={{ color: "var(--muted-foreground)" }}
                formatter={(value: unknown, name: unknown) => {
                  const label = String(name ?? "")
                  const numeric = Number(value)
                  if (!Number.isFinite(numeric)) return [String(value ?? "—"), label] as [string, string]
                  return [`$${numeric.toLocaleString("en-US", { maximumFractionDigits: 1 })}`, label] as [string, string]
                }}
              />
              {chartZones.map((zone) => (
                <ReferenceArea
                  key={zone.id}
                  y1={zone.bottom}
                  y2={zone.top}
                  fill={zone.activeDirection === "bullish" ? "var(--accent)" : "var(--negative)"}
                  fillOpacity={zone.state === "inverted" ? 0.12 : 0.08}
                  stroke={zone.activeDirection === "bullish" ? "var(--accent)" : "var(--negative)"}
                  strokeOpacity={0.35}
                  strokeDasharray={zone.state === "inverted" ? "5 3" : "2 3"}
                />
              ))}
              {profile && (
                <>
                  <ReferenceLine y={profile.poc} stroke="var(--foreground)" strokeOpacity={0.45} strokeDasharray="2 4" label={{ value: `POC ${fmtPrice(profile.poc)}`, position: "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 9 }} />
                  <ReferenceLine y={profile.vah} stroke="var(--accent)" strokeOpacity={0.35} strokeDasharray="4 4" />
                  <ReferenceLine y={profile.val} stroke="var(--accent)" strokeOpacity={0.35} strokeDasharray="4 4" />
                </>
              )}
              {plan && (
                <>
                  <ReferenceLine y={plan.entry} stroke="var(--foreground)" strokeOpacity={0.7} strokeDasharray="6 3" label={{ value: `Entry ${fmtPrice(plan.entry)}`, position: "insideBottomRight", fill: "var(--foreground)", fontSize: 9 }} />
                  <ReferenceLine y={plan.stop} stroke="var(--negative)" strokeOpacity={0.8} strokeDasharray="6 3" label={{ value: `Stop ${fmtPrice(plan.stop)}`, position: "insideBottomRight", fill: "var(--negative)", fontSize: 9 }} />
                  <ReferenceLine y={plan.target1} stroke="var(--accent)" strokeOpacity={0.9} strokeDasharray="6 3" label={{ value: `Target ${fmtPrice(plan.target1)}`, position: "insideTopRight", fill: "var(--accent)", fontSize: 9 }} />
                </>
              )}
              <Area type="monotone" dataKey="close" name="Close" stroke="var(--foreground)" strokeWidth={1.5} fill="url(#qtPriceFill)" fillOpacity={1} dot={false} isAnimationActive={false} />
              <defs>
                <linearGradient id="qtPriceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--foreground)" stopOpacity={0.1} />
                  <stop offset="100%" stopColor="var(--foreground)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <Line type="monotone" dataKey="ema13" name="EMA 13" stroke="var(--accent)" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
              <Line type="monotone" dataKey="ema34" name="EMA 34" stroke="var(--muted-foreground)" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
              <Line type="monotone" dataKey="ema200" name="EMA 200" stroke="var(--muted-foreground)" strokeWidth={1.2} strokeOpacity={0.65} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="qt-chart-foot">
          <span>Price: last closed 1h candle at {fmtTime(snapshot.lastCandleTime)} UTC</span>
          <span>RSI(1h) {a1h.momentum.rsi === null ? "—" : a1h.momentum.rsi.toFixed(1)} · ATR {a1h.volatility.atrPct === null ? "—" : `${a1h.volatility.atrPct.toFixed(2)}%`}</span>
        </div>
      </Panel>

      <div className="qt-side-stack">
        <Panel
          kicker="VOLUME PROFILE · 96H"
          title="Value area"
          action={profile ? <Tag tone="neutral">POC {fmtPrice(profile.poc)}</Tag> : undefined}
        >
          {!profile ? (
            <p className="qt-empty-line">Not enough data for the volume profile.</p>
          ) : (
            <>
              <div className="qt-vp-levels">
                <div>
                  <span>VAH</span>
                  <strong>{fmtPrice(profile.vah)}</strong>
                </div>
                <div>
                  <span>POC</span>
                  <strong>{fmtPrice(profile.poc)}</strong>
                </div>
                <div>
                  <span>VAL</span>
                  <strong>{fmtPrice(profile.val)}</strong>
                </div>
              </div>
              <div className="qt-vp" role="img" aria-label={`Volume profile over ${profile.lookback} hours. Point of control ${fmtPrice(profile.poc)}, value area ${fmtPrice(profile.val)} to ${fmtPrice(profile.vah)}.`}>
                {profileRows.map((bin) => {
                  const isPoc = profile.poc >= bin.low && profile.poc <= bin.high
                  return (
                    <div key={bin.low} className={`qt-vp-row ${isPoc ? "is-poc" : ""} ${bin.inVA ? "in-va" : "out-va"}`}>
                      <span className="qt-vp-price">{fmtPrice(bin.mid)}</span>
                      <span className="qt-vp-track">
                        <span style={{ width: `${bin.width}%` }} />
                      </span>
                    </div>
                  )
                })}
              </div>
              <p className="qt-vp-foot">
                Last price {fmtPrice(snapshot.price)} is{" "}
                {snapshot.price > profile.vah
                  ? "above the value area — buyers in control"
                  : snapshot.price < profile.val
                    ? "below the value area — sellers in control"
                    : snapshot.price > profile.poc
                      ? "inside value, above the point of control"
                      : "inside value, below the point of control"}
                .
              </p>
            </>
          )}
        </Panel>

        <Panel kicker="STRUCTURE MAP · 1H" title="Gaps and liquidity">
          <h3 className="qt-subhead">Active FVG / iFVG zones</h3>
          <ZoneList zones={activeZones} />
          <h3 className="qt-subhead">Liquidity pools</h3>
          <PoolList pools={pools} />
        </Panel>
      </div>
    </div>
  )
}
