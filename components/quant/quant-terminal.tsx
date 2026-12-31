"use client"

import { useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import {
  Activity,
  Bell,
  Bitcoin,
  ChevronDown,
  CircleHelp,
  Clock3,
  Cpu,
  Database,
  Gauge,
  Layers3,
  LineChart,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react"
import type { MarketSnapshot } from "@/lib/quant/engine"
import type { MlPrediction, ModelMeta } from "@/lib/quant/model"
import { BacktestPanel } from "./backtest-panel"
import { ConfluenceCard, ForecastCard, TradePlanCard } from "./confluence"
import { DataPanel } from "./data-panel"
import { ModelCard } from "./model-card"
import { NotificationsPanel } from "./notifications-panel"
import { PaperPanel } from "./paper-panel"
import { MtfMatrix, StructureSection } from "./structure"
import { Panel, Tag, fmtDateTime, fmtPrice, fmtTime, toneFromDirection } from "./ui"

type PredictResponse = { product: string; prediction: MlPrediction; model: ModelMeta }

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok) throw new Error(payload?.error ?? `Request failed (${response.status})`)
  return payload as T
}

export function QuantTerminal() {
  const [syncing, setSyncing] = useState(false)
  const [syncNote, setSyncNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  const snapshotSwr = useSWR<MarketSnapshot>("/api/quant/snapshot", getJson, {
    refreshInterval: 30_000,
    keepPreviousData: true,
  })
  const predictSwr = useSWR<PredictResponse>("/api/quant/predict", getJson, {
    refreshInterval: 60_000,
    keepPreviousData: true,
  })

  const snapshot = snapshotSwr.data
  const model = predictSwr.data?.model

  const syncData = async () => {
    setSyncing(true)
    setSyncNote(null)
    try {
      const response = await fetch("/api/data/sync", { method: "POST" })
      const payload = await response.json()
      const parts = Object.entries(payload.results ?? {}).map(([tf, result]) => {
        const r = result as { upserted?: number; error?: string }
        return r.error ? `${tf}: failed` : `${tf}: +${r.upserted}`
      })
      if (!response.ok) throw new Error(`Coinbase sync issue (${parts.join(", ")})`)
      setSyncNote({ tone: "ok", text: `Synced latest candles — ${parts.join(" · ")}. Quality ${payload.quality?.status ?? "n/a"} (${payload.quality?.score ?? "–"}).` })
      await Promise.all([snapshotSwr.mutate(), predictSwr.mutate()])
    } catch (err) {
      setSyncNote({ tone: "error", text: err instanceof Error ? err.message : "Sync failed" })
    } finally {
      setSyncing(false)
    }
  }

  const error = snapshotSwr.error ?? predictSwr.error
  const price = snapshot?.livePrice ?? snapshot?.price ?? 0
  const dirTone = toneFromDirection(snapshot?.confluence.direction)

  return (
    <main className="dashboard-shell">
      <aside className="sidebar" aria-label="Main navigation">
        <Link className="brand" href="/" aria-label="Signal home">
          <span className="brand-mark"><Bitcoin aria-hidden="true" /></span>
          <span>signal<span className="brand-dot">.</span></span>
        </Link>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav">
          <Link className="nav-item" href="/"><Activity aria-hidden="true" /> Overview</Link>
          <a className="nav-item nav-item-active" href="#top" aria-current="page"><Cpu aria-hidden="true" /> Quant terminal</a>
          <a className="nav-item" href="#model"><Gauge aria-hidden="true" /> Model</a>
          <a className="nav-item" href="#paper"><Wallet aria-hidden="true" /> Paper desk</a>
          <a className="nav-item" href="#backtest"><LineChart aria-hidden="true" /> Backtests</a>
          <a className="nav-item" href="#alerts"><Bell aria-hidden="true" /> Alerts</a>
          <a className="nav-item" href="#data"><Database aria-hidden="true" /> Data</a>
        </nav>
        <div className="side-spacer" />
        <div className="sidebar-note">
          <div className="note-icon"><ShieldCheck aria-hidden="true" /></div>
          <p>Research mode</p>
          <span>Signals, backtests and paper fills only. No exchange keys, no real orders. Not financial advice.</span>
        </div>
        <div className="profile-row">
          <div className="avatar">ON</div>
          <div className="profile-copy"><strong>Quant workspace</strong><span>Local SQLite · XGBoost</span></div>
          <ChevronDown aria-hidden="true" className="profile-chevron" />
        </div>
      </aside>

      <section className="dashboard-main" id="top">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>Quant terminal</strong></div>
          <div className="topbar-actions">
            <span className="market-status"><span className="status-dot" /> Coinbase · BTC/USD</span>
            <button className="icon-button" type="button" aria-label="Refresh all data" onClick={() => { void snapshotSwr.mutate(); void predictSwr.mutate() }}>
              <RefreshCw aria-hidden="true" />
            </button>
            <button className="icon-button" type="button" aria-label="About the quant engine" title="Research tooling only — not financial advice">
              <CircleHelp aria-hidden="true" />
            </button>
            <div className="top-avatar" aria-label="Profile">ON</div>
          </div>
        </header>

        <div className="qt-page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><span className="live-pip" /> BTC / USD <span className="eyebrow-divider">·</span> QUANT ENGINE V1</div>
              <h1>Quant terminal</h1>
              <p className="page-subtitle">
                Multi-timeframe confluence, calibrated XGBoost 48h forecast, backtests, paper execution and phone alerts.
              </p>
            </div>
            <div className="heading-actions">
              <button className="outline-button qt-heading-button" type="button" onClick={() => { void snapshotSwr.mutate(); void predictSwr.mutate() }} style={{ marginTop: 0, width: "auto" }}>
                <RefreshCw aria-hidden="true" /> Refresh
              </button>
              <button className="primary-button" type="button" onClick={() => void syncData()} disabled={syncing}>
                <Database aria-hidden="true" /> {syncing ? "Syncing…" : "Sync data"}
              </button>
            </div>
          </div>

          {syncNote && (
            <div className={`qt-banner ${syncNote.tone === "ok" ? "is-ok" : "is-error"}`} role="status" style={{ marginBottom: 14 }}>
              {syncNote.text}
            </div>
          )}
          {error && !snapshot && (
            <div className="qt-banner is-error" role="alert" style={{ marginBottom: 14 }}>
              {error instanceof Error ? error.message : "Unable to load the quant engine."} Make sure the historical database was ingested (run the ingest script) and refresh.
            </div>
          )}
          {error && snapshot && (
            <div className="qt-banner is-warn" role="status" style={{ marginBottom: 14 }}>
              Couldn&apos;t refresh the latest snapshot — showing the last successful reading.
            </div>
          )}

          {!snapshot && !error && (
            <div className="qt-panel qt-loading">
              <span className="live-pip" /> Loading historical candles, confluence and model forecast…
            </div>
          )}

          {snapshot && (
            <>
              <div className="qt-statusline">
                <span><span className="qt-mono">{fmtPrice(price)}</span> live Coinbase BTC/USD</span>
                <span>Last closed 1h bar <strong className="qt-mono">{fmtTime(snapshot.lastCandleTime)} UTC</strong></span>
                <span>Snapshot <strong className="qt-mono">{fmtDateTime(snapshot.generatedAt)} UTC</strong></span>
                <span>Engine <Tag tone={dirTone}>{snapshot.confluence.direction.toUpperCase()} {snapshot.confluence.grade}</Tag></span>
              </div>

              <div className="qt-hero-grid">
                <ConfluenceCard confluence={snapshot.confluence} prediction={snapshot.prediction} />
                <ForecastCard prediction={snapshot.prediction} />
                <div className="qt-hero-side">
                  <TradePlanCard plan={snapshot.confluence.plan} price={snapshot.price} direction={snapshot.confluence.direction} grade={snapshot.confluence.grade} />
                  <Panel kicker="ENGINE CLOCK" title="Next events">
                    <ul className="qt-event-clock">
                      {snapshot.nextEvents.map((event) => (
                        <li key={event.label}>
                          <Clock3 aria-hidden="true" />
                          <div>
                            <strong>{event.label}</strong>
                            <span>{fmtTime(event.at)} UTC</span>
                          </div>
                        </li>
                      ))}
                      <li>
                        <Layers3 aria-hidden="true" />
                        <div>
                          <strong>Timeframes analysed</strong>
                          <span>4h regime · 1h signal · 15m timing</span>
                        </div>
                      </li>
                    </ul>
                    <p className="qt-fineprint">{snapshot.disclaimer}</p>
                  </Panel>
                </div>
              </div>

              <div className="qt-section">
                <MtfMatrix analyses={snapshot.analyses} />
              </div>

              <div className="qt-section">
                <StructureSection snapshot={snapshot} />
              </div>

              {model ? (
                <div className="qt-section">
                  <ModelCard meta={model} />
                </div>
              ) : (
                <div className="qt-section qt-panel qt-loading">
                  <span className="live-pip" /> Loading model validation…
                </div>
              )}

              <div className="qt-section">
                <PaperPanel snapshot={snapshot} />
              </div>

              <div className="qt-section">
                <BacktestPanel />
              </div>

              <div className="qt-two-col qt-section">
                <NotificationsPanel />
                <DataPanel />
              </div>
            </>
          )}

          <footer className="page-footer qt-footer">
            <span><ShieldCheck aria-hidden="true" /> Research only — probabilistic signals, simulated fills, no financial advice.</span>
            <span>signal. quant engine · SQLite history · XGBoost 48h model · Coinbase spot</span>
          </footer>
        </div>
      </section>
    </main>
  )
}
