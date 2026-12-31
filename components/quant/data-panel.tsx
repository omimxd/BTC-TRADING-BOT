"use client"

import { useState } from "react"
import useSWR from "swr"
import { DatabaseZap, RefreshCw, ShieldCheck } from "lucide-react"
import type { QualityReport } from "@/lib/quant/quality"
import { Dot, Panel, Tag, fmtDateTime, fmtTime, type Tone } from "./ui"

type QualityResponse = {
  report: QualityReport
  database: {
    rows: { timeframe: string; count: number; first: number; last: number }[]
    runs: Record<string, unknown>[]
    dbPath: string
  }
}

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok) throw new Error(payload?.error ?? `Request failed (${response.status})`)
  return payload as QualityResponse
}

function statusTone(status: QualityReport["overall"]["status"]): Tone | "warn" {
  return status === "ok" ? "long" : status === "fail" ? "short" : "warn"
}

function fmtDay(sec: number) {
  return new Date(sec * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "2-digit",
    timeZone: "UTC",
  })
}

export function DataPanel() {
  const { data, error, mutate } = useSWR<QualityResponse>("/api/data/quality", fetcher, {
    revalidateOnFocus: false,
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [syncMessage, setSyncMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  const syncLatest = async () => {
    setBusy("sync")
    setSyncMessage(null)
    try {
      const response = await fetch("/api/data/sync", { method: "POST" })
      const payload = await response.json()
      const parts = Object.entries(payload.results ?? {}).map(([tf, result]) => {
        const r = result as { upserted?: number; error?: string }
        return r.error ? `${tf}: ${r.error}` : `${tf}: ${r.upserted} bars`
      })
      setSyncMessage({
        tone: response.ok ? "ok" : "error",
        text: response.ok ? `Synced latest Coinbase candles — ${parts.join(", ")}.` : `Sync problem — ${parts.join(", ")}`,
      })
      await mutate()
    } catch (err) {
      setSyncMessage({ tone: "error", text: err instanceof Error ? err.message : "Sync failed" })
    } finally {
      setBusy(null)
    }
  }

  const rerunChecks = async () => {
    setBusy("check")
    try {
      const response = await fetch("/api/data/quality", { method: "POST" })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload?.error ?? "Checks failed")
      await mutate(payload as QualityResponse, { revalidate: false })
    } catch (err) {
      setSyncMessage({ tone: "error", text: err instanceof Error ? err.message : "Checks failed" })
    } finally {
      setBusy(null)
    }
  }

  const report = data?.report

  return (
    <Panel
      id="data"
      kicker="SQLITE HISTORICAL DATABASE"
      title="Data quality"
      subtitle="Bitcoin spot candles collected from Coinbase Exchange into a local SQLite store, checked for gaps and anomalies."
      action={
        report ? (
          <Tag tone={statusTone(report.overall.status)}>
            {report.overall.status.toUpperCase()} · {report.overall.score}/100
          </Tag>
        ) : undefined
      }
      className="qt-data-panel"
    >
      {error && <div className="qt-banner is-error" role="alert">{error instanceof Error ? error.message : "Unable to load data quality"}</div>}
      {syncMessage && (
        <div className={`qt-banner ${syncMessage.tone === "ok" ? "is-ok" : "is-error"}`} role="status">
          {syncMessage.text}
        </div>
      )}

      <div className="qt-button-row">
        <button type="button" className="qt-button is-primary" onClick={() => void syncLatest()} disabled={busy !== null}>
          <DatabaseZap aria-hidden="true" /> {busy === "sync" ? "Syncing…" : "Sync latest candles"}
        </button>
        <button type="button" className="qt-button" onClick={() => void rerunChecks()} disabled={busy !== null}>
          <RefreshCw aria-hidden="true" className={busy === "check" ? "qt-spin" : ""} /> Re-run checks
        </button>
      </div>

      {!report ? (
        <p className="qt-empty-line">Loading database report…</p>
      ) : (
        <>
          <div className="qt-table-wrap">
            <table className="qt-table qt-compact-table">
              <caption className="sr-only">Data quality by timeframe</caption>
              <thead>
                <tr>
                  <th scope="col">Frame</th>
                  <th scope="col">Bars</th>
                  <th scope="col">Coverage</th>
                  <th scope="col">Missing</th>
                  <th scope="col">Bad bars</th>
                  <th scope="col">Score</th>
                </tr>
              </thead>
              <tbody>
                {report.timeframes.map((tf) => (
                  <tr key={tf.timeframe}>
                    <th scope="row" className="qt-tf-cell">{tf.timeframe}</th>
                    <td className="qt-mono">{tf.bars.toLocaleString("en-US")}</td>
                    <td className="qt-mono qt-nowrap" title={tf.bars ? `${fmtTime(tf.firstTime)} → ${fmtTime(tf.lastTime)} UTC` : undefined}>
                      {tf.bars ? `${fmtDay(tf.firstTime)} → ${fmtDay(tf.lastTime)}` : "—"}
                    </td>
                    <td className="qt-mono qt-nowrap">
                      {tf.bars ? (
                        <>
                          {tf.missingPct.toFixed(2)}%
                          <span className="qt-muted"> · {tf.gapCount} gap{tf.gapCount === 1 ? "" : "s"}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="qt-mono">{tf.bars ? tf.ohlcViolations + tf.zeroVolumeBars : "—"}</td>
                    <td>
                      <span className="qt-inline-status">
                        <Dot tone={statusTone(tf.status)} />
                        <span className="qt-mono">{tf.score}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="qt-issue-list">
            {report.timeframes.flatMap((tf) =>
              tf.issues.map((issue) => (
                <li key={`${tf.timeframe}-${issue.code}-${issue.detail}`}>
                  <Dot tone={issue.level === "error" ? "short" : "warn"} />
                  <span>
                    <strong>{tf.timeframe}</strong> · {issue.detail}
                  </span>
                </li>
              )),
            )}
            {report.timeframes.every((tf) => tf.issues.length === 0) && (
              <li>
                <ShieldCheck aria-hidden="true" />
                <span>No gaps, invariant violations or stale series detected.</span>
              </li>
            )}
          </ul>

          <p className="qt-fineprint">
            Report {fmtDateTime(report.generatedAt)} · storage {data?.database.dbPath ?? "data/quant.db"} · 1m = 60 days, 5m = 200 days, 15m = 540 days, 1h = 1,900 days. The 4h series is resampled from closed 1h candles on every analysis.
          </p>
        </>
      )}
    </Panel>
  )
}
