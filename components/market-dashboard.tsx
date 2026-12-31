"use client"

import { useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Bitcoin,
  ChevronDown,
  CircleHelp,
  Clock3,
  Cpu,
  Layers3,
  Radio,
  Settings2,
  ShieldCheck,
  Signal,
  SlidersHorizontal,
  Zap,
} from "lucide-react"
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { ChartContainer, type ChartConfig } from "@/components/ui/chart"
import {
  MARKET_REFRESH_MS,
  TIMEFRAMES,
  type MarketSnapshot,
  type SignalDirection,
  type Timeframe,
} from "@/lib/market"

const chartConfig = {
  price: { label: "BTC price", color: "var(--accent)" },
} satisfies ChartConfig

async function fetchSnapshot(url: string): Promise<MarketSnapshot> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Market data request failed (${response.status})`)
  return (await response.json()) as MarketSnapshot
}

function formatUsd(value: number, digits = 2) {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

function signedUsd(value: number) {
  return `${value >= 0 ? "+" : "−"}${formatUsd(Math.abs(value))}`
}

function signedPct(value: number) {
  return `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}%`
}

function splitPrice(value: number) {
  const [whole, fraction] = value
    .toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split(".")
  return { whole, fraction }
}

const compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 })
const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
})

function formatClock(time: number) {
  return new Date(time).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })
}

function formatUtcClock(time: number) {
  const clock = new Date(time).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "UTC",
  })
  return `${clock} UTC`
}

function NextCheck({ since, intervalMs }: { since: number; intervalMs: number }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [since])

  const remaining = Math.max(0, Math.ceil((since + intervalMs - now) / 1000))
  const minutes = String(Math.floor(remaining / 60)).padStart(2, "0")
  const seconds = String(remaining % 60).padStart(2, "0")
  return (
    <strong>
      in {minutes}:{seconds}
    </strong>
  )
}

function directionLabel(direction: SignalDirection) {
  if (direction === "up") return "UPWARD BIAS"
  if (direction === "down") return "DOWNWARD BIAS"
  return "NO CLEAR BIAS"
}

function activityMarkClass(kind: SignalDirection) {
  if (kind === "up") return "activity-mark"
  if (kind === "down") return "activity-mark activity-mark-down"
  return "activity-mark activity-mark-neutral"
}

function ActivityIcon({ kind }: { kind: SignalDirection }) {
  if (kind === "up") return <ArrowUpRight aria-hidden="true" />
  if (kind === "down") return <ArrowDownRight aria-hidden="true" />
  return <Signal aria-hidden="true" />
}

export function MarketDashboard() {
  const [timeframe, setTimeframe] = useState<Timeframe>("5m")
  const [notificationsOn, setNotificationsOn] = useState(false)
  const [alertArmed, setAlertArmed] = useState(false)
  const [bannerVisible, setBannerVisible] = useState(true)
  const [syncedAt, setSyncedAt] = useState(0)

  const { data, error, isValidating } = useSWR<MarketSnapshot>(
    `/api/market?timeframe=${timeframe}`,
    fetchSnapshot,
    {
      refreshInterval: MARKET_REFRESH_MS,
      keepPreviousData: true,
      onSuccess: () => setSyncedAt(Date.now()),
    },
  )

  const chartPoints = useMemo(
    () =>
      (data?.chart ?? []).map((point) => ({
        time: point.time,
        price: point.price,
        label: formatClock(point.time),
      })),
    [data?.chart],
  )

  const yDomain = useMemo<[number, number]>(() => {
    if (!chartPoints.length) return [0, 1]
    const prices = chartPoints.map((point) => point.price)
    const min = Math.min(...prices)
    const max = Math.max(...prices)
    const padding = Math.max((max - min) * 0.12, max * 0.0004)
    return [min - padding, max + padding]
  }, [chartPoints])

  const priceText = data ? splitPrice(data.price) : null
  const changePositive = (data?.change24hPct ?? 0) >= 0
  const intervalPositive = (data?.intervalChangeAbs ?? 0) >= 0
  const signalDirection: SignalDirection = data?.signal.direction ?? "neutral"
  const signalClass =
    signalDirection === "up"
      ? "signal-callout is-up"
      : signalDirection === "down"
        ? "signal-callout is-down"
        : "signal-callout is-neutral"

  return (
    <main className="dashboard-shell">
      <aside className="sidebar" aria-label="Main navigation">
        <a className="brand" href="#overview" aria-label="Signal home">
          <span className="brand-mark"><Bitcoin aria-hidden="true" /></span>
          <span>signal<span className="brand-dot">.</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav">
          <a className="nav-item nav-item-active" href="#overview"><Activity aria-hidden="true" /> Overview</a>
          <a className="nav-item" href="#signals"><Radio aria-hidden="true" /> Signals <span className="nav-count">{data?.activity.length ?? "–"}</span></a>
          <a className="nav-item" href="#indicators"><Layers3 aria-hidden="true" /> Indicators</a>
          <a className="nav-item" href="/terminal"><Cpu aria-hidden="true" /> Quant terminal</a>
        </nav>
        <div className="side-spacer" />
        <div className="sidebar-note">
          <div className="note-icon"><ShieldCheck aria-hidden="true" /></div>
          <p>Live market data</p>
          <span>Read-only BTC/USD spot feed from Coinbase. No exchange account connected.</span>
        </div>
        <button className="nav-item settings-link" type="button" onClick={() => setNotificationsOn((value) => !value)}>
          <Settings2 aria-hidden="true" /> Settings
        </button>
        <div className="profile-row">
          <div className="avatar">ON</div>
          <div className="profile-copy"><strong>My workspace</strong><span>Free plan</span></div>
          <ChevronDown aria-hidden="true" className="profile-chevron" />
        </div>
      </aside>

      <section className="dashboard-main" id="overview">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>Overview</strong></div>
          <div className="topbar-actions">
            <span className="market-status"><span className="status-dot" /> Live · Coinbase</span>
            <button className="icon-button" type="button" aria-label="Help"><CircleHelp aria-hidden="true" /></button>
            <div className="top-avatar" aria-label="Profile">ON</div>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><span className="live-pip" /> BTC / USD <span className="eyebrow-divider">·</span> BITCOIN</div>
              <h1>Market overview</h1>
              <p className="page-subtitle">A clear read on short-term momentum.</p>
            </div>
            <div className="heading-actions">
              <button className={`notification-button ${notificationsOn ? "is-enabled" : ""}`} type="button" onClick={() => setNotificationsOn((value) => !value)} aria-pressed={notificationsOn}>
                <Bell aria-hidden="true" /> {notificationsOn ? "Notifications on" : "Notifications off"}
              </button>
              <button className={`primary-button ${alertArmed ? "is-armed" : ""}`} type="button" onClick={() => setAlertArmed((value) => !value)} aria-pressed={alertArmed}>
                <Zap aria-hidden="true" /> {alertArmed ? "Alert armed" : "Create alert"}
              </button>
            </div>
          </div>

          {bannerVisible && (
            <div className="demo-banner" role="note">
              <span className="demo-label"><span className="status-dot" /> LIVE DATA</span>
              <span>BTC/USD spot prices and volume from Coinbase Exchange, refreshed every {MARKET_REFRESH_MS / 1000} seconds. Informational only — not financial advice.</span>
              <button type="button" aria-label="Dismiss data notice" onClick={() => setBannerVisible(false)}>×</button>
            </div>
          )}
          {error && (
            <div className="demo-banner is-error" role="alert">
              <span className="demo-label"><span className="status-dot" /> DATA FEED ISSUE</span>
              <span>{data ? "Couldn't refresh the live feed. Showing the last successful reading." : "Live market data is temporarily unavailable. Retrying automatically."}</span>
            </div>
          )}

          <section className="metric-grid" aria-label="Bitcoin market summary">
            <article className="metric-card price-card">
              <div className="metric-label">BTC / USD <span className="asset-tag">SPOT</span></div>
              <div className="metric-value">
                {priceText ? (
                  <>
                    ${priceText.whole}
                    <span className="metric-decimal">.{priceText.fraction}</span>
                  </>
                ) : (
                  "—"
                )}
              </div>
              <div className="metric-foot">
                {data ? (
                  <span className={changePositive ? "change-positive" : "change-negative"}>
                    {changePositive ? <ArrowUpRight aria-hidden="true" /> : <ArrowDownRight aria-hidden="true" />}
                    {signedPct(data.change24hPct)}
                  </span>
                ) : (
                  <span>24h change</span>
                )}
                <span>Past 24 hours</span>
              </div>
            </article>
            <article className="metric-card">
              <div className="metric-label">24H HIGH / LOW</div>
              <div className="range-value">
                <span>{data ? formatUsd(data.high24h, 0) : "—"}</span>
                <span className="range-separator">/</span>
                <span>{data ? formatUsd(data.low24h, 0) : "—"}</span>
              </div>
              <div className="range-track"><span style={{ width: `${data?.rangePosition ?? 0}%` }} /></div>
              <div className="metric-foot"><span>Range position</span><span>{data ? `${Math.round(data.rangePosition)}%` : "—"}</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-label">24H VOLUME</div>
              <div className="metric-value">
                {data ? (
                  <>
                    {compactNumber.format(data.volumeBtc)}
                    <span className="metric-unit">BTC</span>
                  </>
                ) : (
                  "—"
                )}
              </div>
              <div className="metric-foot"><span>Base volume</span><span>{data ? `≈ ${compactUsd.format(data.volumeNotionalUsd)}` : "—"}</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-label">MARKET SENTIMENT</div>
              <div className="sentiment-value"><span className="sentiment-dot" /> {data ? data.sentiment.label : "—"}</div>
              <div className="metric-foot"><span>Composite reading</span><span>{data ? `${data.sentiment.score} / 100` : "—"}</span></div>
            </article>
          </section>

          <div className="content-grid">
            <section className="panel chart-panel" aria-labelledby="price-chart-heading">
              <div className="panel-header chart-header">
                <div>
                  <div className="panel-kicker">PRICE ACTION</div>
                  <h2 id="price-chart-heading">Bitcoin <span className="chart-current">{data ? formatUsd(data.price) : "—"}</span></h2>
                  <p className="panel-subtitle">
                    {data ? (
                      <>
                        <span className={intervalPositive ? "change-positive" : "change-negative"}>
                          {signedUsd(data.intervalChangeAbs)} ({signedPct(data.intervalChangePct)})
                        </span>{" "}
                        over the selected interval
                      </>
                    ) : (
                      "over the selected interval"
                    )}
                  </p>
                </div>
                <div className="timeframe-switch" role="group" aria-label="Chart timeframe">
                  {TIMEFRAMES.map((period) => (
                    <button key={period} type="button" className={timeframe === period ? "timeframe-active" : ""} aria-pressed={timeframe === period} onClick={() => setTimeframe(period)}>{period}</button>
                  ))}
                </div>
              </div>
              <div className="chart-wrap">
                {chartPoints.length ? (
                  <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto">
                    <AreaChart data={chartPoints} margin={{ top: 12, right: 10, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.2} />
                          <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={12} minTickGap={28} />
                      <YAxis domain={yDomain} orientation="right" axisLine={false} tickLine={false} tickMargin={8} width={70} tickFormatter={(value: number) => `$${(value / 1000).toFixed(1)}k`} />
                      <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--foreground)" }} formatter={(value) => [formatUsd(Number(value)), "BTC / USD"]} />
                      <Area type="monotone" dataKey="price" stroke="var(--color-price)" strokeWidth={2.5} fill="url(#priceFill)" activeDot={{ r: 4, fill: "var(--accent)", stroke: "var(--background)", strokeWidth: 2 }} />
                    </AreaChart>
                  </ChartContainer>
                ) : (
                  <div className="chart-empty" aria-live="polite">Loading live price data…</div>
                )}
              </div>
              <div className="chart-footer">
                <span><span className="chart-legend-dot" /> BTC / USD · Coinbase</span>
                <span>
                  <Clock3 aria-hidden="true" /> {data ? `Updated ${formatUtcClock(data.updatedAt)}` : "Waiting for live data"}
                  {isValidating && data ? <><span className="footer-separator">·</span> Updating…</> : null}
                </span>
              </div>
            </section>

            <section className="panel signal-panel" aria-labelledby="signal-heading">
              <div className="panel-header signal-title-row">
                <div><div className="panel-kicker">MODEL READ</div><h2 id="signal-heading">Signal snapshot</h2></div>
                <span className="signal-badge"><span className="status-dot" /> LIVE</span>
              </div>
              <div className={signalClass}>
                <div className="signal-icon">
                  {signalDirection === "up" ? <ArrowUpRight aria-hidden="true" /> : signalDirection === "down" ? <ArrowDownRight aria-hidden="true" /> : <Signal aria-hidden="true" />}
                </div>
                <div><span className="signal-direction">{data ? directionLabel(signalDirection) : "CALCULATING"}</span><strong>{data ? data.signal.strength : "—"}</strong></div>
                <span className="signal-confidence">{data ? data.signal.confidence : "—"}<span>%</span></span>
              </div>
              <div className="confidence-track"><span style={{ width: `${data?.signal.confidence ?? 0}%` }} /></div>
              <div className="confidence-caption">
                <span>RSI · MACD · EMA composite</span>
                <span>{data ? `Score ${data.signal.score > 0 ? "+" : ""}${data.signal.score} / ${data.signal.maxScore}` : "—"}</span>
              </div>
              <div className="signal-divider" />
              <div className="signal-details">
                <div><span>Timeframe</span><strong>{timeframe} <span>candles</span></strong></div>
                <div><span>Last evaluated</span><strong>{data ? formatUtcClock(data.updatedAt) : "—"}</strong></div>
                <div>
                  <span>Next refresh</span>
                  {data ? <NextCheck since={syncedAt || Date.now()} intervalMs={MARKET_REFRESH_MS} /> : <strong>—</strong>}
                </div>
              </div>
              <button className="outline-button" type="button" onClick={() => setAlertArmed((value) => !value)}><Bell aria-hidden="true" /> {alertArmed ? "Disable signal alert" : "Alert me on changes"}</button>
              <p className="signal-disclaimer">Indicators are calculated from public Coinbase candles. Not a prediction or financial advice.</p>
            </section>
          </div>

          <div className="lower-grid">
            <section className="panel indicators-panel" id="indicators" aria-labelledby="indicators-heading">
              <div className="panel-header compact-panel-header">
                <div><div className="panel-kicker">TECHNICAL ANALYSIS</div><h2 id="indicators-heading">Indicator summary</h2></div>
                <button className="small-icon-button" type="button" aria-label="Indicator settings"><SlidersHorizontal aria-hidden="true" /></button>
              </div>
              <div className="indicator-list">
                {data?.indicators.length ? (
                  data.indicators.map((indicator) => (
                    <div className="indicator-row" key={indicator.name}>
                      <div className="indicator-copy"><span>{indicator.name}</span><strong>{indicator.value}</strong></div>
                      <div className="indicator-meter" aria-label={`${indicator.name}: ${indicator.detail}`}><span style={{ width: `${indicator.meter}%` }} /></div>
                      <span className="indicator-detail">{indicator.detail}</span>
                    </div>
                  ))
                ) : (
                  <div className="panel-empty">Loading live indicators…</div>
                )}
              </div>
              <div className="indicator-foot"><Cpu aria-hidden="true" /><span>Computed from {data?.timeframe ?? timeframe} Coinbase candles</span><button type="button">View methodology</button></div>
            </section>

            <section className="panel activity-panel" id="signals" aria-labelledby="activity-heading">
              <div className="panel-header compact-panel-header">
                <div><div className="panel-kicker">RECENT ACTIVITY</div><h2 id="activity-heading">Signal history</h2></div>
                <button className="text-link" type="button">View all <ArrowUpRight aria-hidden="true" /></button>
              </div>
              <div className="activity-list">
                {data?.activity.length ? (
                  data.activity.map((event) => (
                    <div className="activity-row" key={`${event.time}-${event.kind}`}>
                      <span className={activityMarkClass(event.kind)}><ActivityIcon kind={event.kind} /></span>
                      <div className="activity-copy"><strong>{event.title}</strong><span>{event.detail}</span></div>
                      <time dateTime={new Date(event.time).toISOString()}>{formatClock(event.time)}</time>
                    </div>
                  ))
                ) : (
                  <div className="panel-empty">Loading signal history…</div>
                )}
              </div>
            </section>
          </div>

          <footer className="page-footer"><span><ShieldCheck aria-hidden="true" /> Live Coinbase spot data · No trades are placed</span><span>Auto-refresh every {MARKET_REFRESH_MS / 1000}s</span></footer>
        </div>
      </section>
    </main>
  )
}
