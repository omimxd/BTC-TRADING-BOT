"use client"

import { useMemo, useState } from "react"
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

type Timeframe = "1m" | "5m" | "15m"
type ChartPoint = { time: string; price: number }

const chartData: Record<Timeframe, ChartPoint[]> = {
  "1m": [
    { time: "09:10", price: 67110 }, { time: "09:12", price: 67138 }, { time: "09:14", price: 67120 },
    { time: "09:16", price: 67182 }, { time: "09:18", price: 67156 }, { time: "09:20", price: 67218 },
    { time: "09:22", price: 67202 }, { time: "09:24", price: 67262 }, { time: "09:26", price: 67240 },
    { time: "09:28", price: 67286 }, { time: "09:30", price: 67264 }, { time: "09:32", price: 67314 },
    { time: "09:34", price: 67302 }, { time: "09:36", price: 67348 }, { time: "09:38", price: 67332 },
    { time: "09:40", price: 67382 }, { time: "09:42", price: 67360 }, { time: "09:44", price: 67420 },
  ],
  "5m": [
    { time: "08:20", price: 66880 }, { time: "08:30", price: 66936 }, { time: "08:40", price: 66892 },
    { time: "08:50", price: 67008 }, { time: "09:00", price: 66976 }, { time: "09:10", price: 67110 },
    { time: "09:20", price: 67182 }, { time: "09:30", price: 67264 }, { time: "09:40", price: 67382 },
  ],
  "15m": [
    { time: "06:00", price: 66620 }, { time: "06:30", price: 66742 }, { time: "07:00", price: 66698 },
    { time: "07:30", price: 66904 }, { time: "08:00", price: 66832 }, { time: "08:30", price: 66936 },
    { time: "09:00", price: 66976 }, { time: "09:30", price: 67264 }, { time: "10:00", price: 67382 },
  ],
}

const chartConfig = {
  price: { label: "BTC price", color: "var(--chart-1)" },
} satisfies ChartConfig

const indicators = [
  { name: "RSI (14)", value: "58.4", detail: "Neutral zone", width: "58%" },
  { name: "MACD", value: "Bullish cross", detail: "Signal line crossed", width: "68%" },
  { name: "EMA trend", value: "Above EMA 20", detail: "Short-term strength", width: "72%" },
]

export function MarketDashboard() {
  const [timeframe, setTimeframe] = useState<Timeframe>("5m")
  const [notificationsOn, setNotificationsOn] = useState(false)
  const [alertArmed, setAlertArmed] = useState(false)
  const data = useMemo(() => chartData[timeframe], [timeframe])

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
          <a className="nav-item" href="#signals"><Radio aria-hidden="true" /> Signals <span className="nav-count">3</span></a>
          <a className="nav-item" href="#indicators"><Layers3 aria-hidden="true" /> Indicators</a>
        </nav>
        <div className="side-spacer" />
        <div className="sidebar-note">
          <div className="note-icon"><ShieldCheck aria-hidden="true" /></div>
          <p>Practice mode</p>
          <span>No exchange connected. Signals are illustrative.</span>
        </div>
        <button className="nav-item settings-link" type="button" onClick={() => setNotificationsOn((value) => !value)}>
          <Settings2 aria-hidden="true" /> Settings
        </button>
        <div className="profile-row">
          <div className="avatar">JD</div>
          <div className="profile-copy"><strong>Demo workspace</strong><span>Free plan</span></div>
          <ChevronDown aria-hidden="true" className="profile-chevron" />
        </div>
      </aside>

      <section className="dashboard-main" id="overview">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>Overview</strong></div>
          <div className="topbar-actions">
            <span className="market-status"><span className="status-dot" /> Market open</span>
            <button className="icon-button" type="button" aria-label="Help"><CircleHelp aria-hidden="true" /></button>
            <div className="top-avatar" aria-label="Demo profile">JD</div>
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
              <button className={`primary-button ${alertArmed ? "is-armed" : ""}`} type="button" onClick={() => setAlertArmed((value) => !value)}>
                <Zap aria-hidden="true" /> {alertArmed ? "Alert armed" : "Create alert"}
              </button>
            </div>
          </div>

          <div className="demo-banner" role="note">
            <span className="demo-label"><span className="status-dot" /> DEMO DATA</span>
            <span>Illustrative market data and signals only — not connected to a live exchange and not financial advice.</span>
            <button type="button" aria-label="Dismiss demo notice" onClick={(event) => event.currentTarget.parentElement?.remove()}>×</button>
          </div>

          <section className="metric-grid" aria-label="Bitcoin market summary">
            <article className="metric-card price-card">
              <div className="metric-label">BTC / USD <span className="asset-tag">SPOT</span></div>
              <div className="metric-value">$67,382<span className="metric-decimal">.40</span></div>
              <div className="metric-foot"><span className="change-positive"><ArrowUpRight aria-hidden="true" /> +2.84%</span><span>Past 24 hours</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-label">24H HIGH / LOW</div>
              <div className="range-value"><span>$68,140</span><span className="range-separator">/</span><span>$65,920</span></div>
              <div className="range-track"><span /></div>
              <div className="metric-foot"><span>Range position</span><span>66%</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-label">24H VOLUME</div>
              <div className="metric-value">$1.42<span className="metric-unit">B</span></div>
              <div className="metric-foot"><span>BTC traded</span><span>21.08K BTC</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-label">MARKET SENTIMENT</div>
              <div className="sentiment-value"><span className="sentiment-dot" /> Cautiously bullish</div>
              <div className="metric-foot"><span>Composite reading</span><span>58 / 100</span></div>
            </article>
          </section>

          <div className="content-grid">
            <section className="panel chart-panel" aria-labelledby="price-chart-heading">
              <div className="panel-header chart-header">
                <div>
                  <div className="panel-kicker">PRICE ACTION</div>
                  <h2 id="price-chart-heading">Bitcoin <span className="chart-current">$67,382.40</span></h2>
                  <p className="panel-subtitle"><span className="change-positive">+$1,864.22 (2.84%)</span> over the selected interval</p>
                </div>
                <div className="timeframe-switch" role="group" aria-label="Chart timeframe">
                  {(Object.keys(chartData) as Timeframe[]).map((period) => (
                    <button key={period} type="button" className={timeframe === period ? "timeframe-active" : ""} aria-pressed={timeframe === period} onClick={() => setTimeframe(period)}>{period}</button>
                  ))}
                </div>
              </div>
              <div className="chart-wrap">
                <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto">
                  <AreaChart data={data} margin={{ top: 12, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.2} />
                        <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
                    <XAxis dataKey="time" axisLine={false} tickLine={false} tickMargin={12} minTickGap={28} />
                    <YAxis domain={["dataMin - 100", "dataMax + 100"]} orientation="right" axisLine={false} tickLine={false} tickMargin={8} width={70} tickFormatter={(value: number) => `$${(value / 1000).toFixed(1)}k`} />
                    <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--foreground)" }} formatter={(value) => [`$${Number(value).toLocaleString()}`, "BTC / USD"]} />
                    <Area type="monotone" dataKey="price" stroke="var(--color-price)" strokeWidth={2.5} fill="url(#priceFill)" activeDot={{ r: 4, fill: "var(--chart-1)", stroke: "var(--background)", strokeWidth: 2 }} />
                  </AreaChart>
                </ChartContainer>
              </div>
              <div className="chart-footer"><span><span className="chart-legend-dot" /> BTC / USD</span><span><Clock3 aria-hidden="true" /> Updated just now <span className="footer-separator">·</span> Sample feed</span></div>
            </section>

            <section className="panel signal-panel" aria-labelledby="signal-heading">
              <div className="panel-header signal-title-row">
                <div><div className="panel-kicker">MODEL READ</div><h2 id="signal-heading">Signal snapshot</h2></div>
                <span className="signal-badge"><span className="status-dot" /> DEMO</span>
              </div>
              <div className="signal-callout">
                <div className="signal-icon"><ArrowUpRight aria-hidden="true" /></div>
                <div><span className="signal-direction">UPWARD BIAS</span><strong>Moderate</strong></div>
                <span className="signal-confidence">62<span>%</span></span>
              </div>
              <div className="confidence-track"><span /></div>
              <div className="confidence-caption"><span>Illustrative confidence</span><span>Low conviction</span></div>
              <div className="signal-divider" />
              <div className="signal-details">
                <div><span>Timeframe</span><strong>{timeframe} <span>scalp</span></strong></div>
                <div><span>Last evaluated</span><strong>09:44:12 UTC</strong></div>
                <div><span>Next check</span><strong>in 00:48</strong></div>
              </div>
              <button className="outline-button" type="button" onClick={() => setAlertArmed((value) => !value)}><Bell aria-hidden="true" /> {alertArmed ? "Disable signal alert" : "Alert me on changes"}</button>
              <p className="signal-disclaimer">Model output is a demo, not a prediction. Always verify independently.</p>
            </section>
          </div>

          <div className="lower-grid">
            <section className="panel indicators-panel" id="indicators" aria-labelledby="indicators-heading">
              <div className="panel-header compact-panel-header">
                <div><div className="panel-kicker">TECHNICAL ANALYSIS</div><h2 id="indicators-heading">Indicator summary</h2></div>
                <button className="small-icon-button" type="button" aria-label="Indicator settings"><SlidersHorizontal aria-hidden="true" /></button>
              </div>
              <div className="indicator-list">
                {indicators.map((indicator) => (
                  <div className="indicator-row" key={indicator.name}>
                    <div className="indicator-copy"><span>{indicator.name}</span><strong>{indicator.value}</strong></div>
                    <div className="indicator-meter" aria-label={`${indicator.name}: ${indicator.detail}`}><span style={{ width: indicator.width }} /></div>
                    <span className="indicator-detail">{indicator.detail}</span>
                  </div>
                ))}
              </div>
              <div className="indicator-foot"><Cpu aria-hidden="true" /><span>3 indicators contributing to the demo model</span><button type="button">View methodology</button></div>
            </section>

            <section className="panel activity-panel" id="signals" aria-labelledby="activity-heading">
              <div className="panel-header compact-panel-header">
                <div><div className="panel-kicker">RECENT ACTIVITY</div><h2 id="activity-heading">Signal history</h2></div>
                <button className="text-link" type="button">View all <ArrowUpRight aria-hidden="true" /></button>
              </div>
              <div className="activity-list">
                <div className="activity-row"><span className="activity-mark"><ArrowUpRight aria-hidden="true" /></span><div className="activity-copy"><strong>Upward bias detected</strong><span>5m timeframe · RSI + MACD alignment</span></div><time>09:44</time></div>
                <div className="activity-row"><span className="activity-mark activity-mark-neutral"><Signal aria-hidden="true" /></span><div className="activity-copy"><strong>Momentum gaining</strong><span>15m timeframe · volume uptick</span></div><time>09:30</time></div>
                <div className="activity-row"><span className="activity-mark activity-mark-neutral"><ArrowDownRight aria-hidden="true" /></span><div className="activity-copy"><strong>Range consolidation</strong><span>1m timeframe · low volatility</span></div><time>09:16</time></div>
              </div>
            </section>
          </div>

          <footer className="page-footer"><span><ShieldCheck aria-hidden="true" /> Practice dashboard · No trades are placed</span><span>Sample values for interface preview</span></footer>
        </div>
      </section>
    </main>
  )
}
