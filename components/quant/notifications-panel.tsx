"use client"

import { useEffect, useState } from "react"
import useSWR from "swr"
import { Send, Wand2 } from "lucide-react"
import type { AlertLogRow, NotificationSettings } from "@/lib/quant/notifications"
import { Dot, Panel, Tag, fmtDateTime } from "./ui"

type NotificationsResponse = { settings: NotificationSettings; alerts: AlertLogRow[] }

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok) throw new Error(payload?.error ?? `Request failed (${response.status})`)
  return payload as NotificationsResponse
}

export function NotificationsPanel() {
  const { data, error, mutate } = useSWR<NotificationsResponse>("/api/notifications", fetcher, {
    revalidateOnFocus: false,
  })
  const [topic, setTopic] = useState("")
  const [enabled, setEnabled] = useState(false)
  const [notifySignals, setNotifySignals] = useState(true)
  const [notifyTrades, setNotifyTrades] = useState(true)
  const [minGrade, setMinGrade] = useState<"A" | "B">("A")
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    if (!data?.settings) return
    setTopic(data.settings.topic ?? "")
    setEnabled(data.settings.enabled)
    setNotifySignals(data.settings.notifySignals)
    setNotifyTrades(data.settings.notifyTrades)
    setMinGrade(data.settings.minGrade)
  }, [data?.settings])

  const update = async (body: Record<string, unknown>, label: string) => {
    setBusy(label)
    setMessage(null)
    try {
      const response = await fetch("/api/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload?.error ?? "Unable to save")
      await mutate(payload as NotificationsResponse, { revalidate: false })
      setMessage({ tone: "ok", text: label === "generate" ? "New private topic generated — save it on your phone." : "Settings saved." })
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Unable to save" })
    } finally {
      setBusy(null)
    }
  }

  const sendTest = async () => {
    setBusy("test")
    setMessage(null)
    try {
      const response = await fetch("/api/notifications", { method: "POST" })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload?.error ?? "Test failed")
      if (payload.alerts) {
        await mutate({ settings: payload.settings, alerts: payload.alerts } as NotificationsResponse, { revalidate: false })
      }
      const result = payload.result as { ok: boolean; sent: boolean; error?: string }
      setMessage(
        result.ok
          ? { tone: "ok", text: "Test push accepted by ntfy — check your phone." }
          : { tone: "error", text: result.error ?? "Test push failed." },
      )
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Test failed" })
    } finally {
      setBusy(null)
    }
  }

  const handleSave = () => {
    if (enabled && !topic.trim()) {
      setMessage({ tone: "error", text: "Generate or enter a topic before turning phone notifications on." })
      return
    }
    void update({ enabled, topic: topic.trim(), notifySignals, notifyTrades, minGrade }, "save")
  }

  return (
    <Panel
      id="alerts"
      kicker="PHONE NOTIFICATIONS · NTFY"
      title="Push alerts to your phone"
      subtitle="Alerts are delivered through ntfy.sh, a free push service with iOS and Android apps. The topic acts as a private channel name."
      action={<Tag tone={data?.settings.enabled ? "long" : "neutral"}>{data?.settings.enabled ? "CONNECTED" : "OFF"}</Tag>}
      className="qt-notify-panel"
    >
      {error && <div className="qt-banner is-error" role="alert">{error instanceof Error ? error.message : "Unable to load notification settings"}</div>}

      <ol className="qt-steps">
        <li>Install the <strong>ntfy</strong> app on your phone (App Store or Google Play).</li>
        <li>In the app tap <strong>+</strong> → subscribe to the topic below. Treat it like a password.</li>
        <li>Switch <strong>Phone notifications</strong> on, save, then send a test push.</li>
      </ol>

      <div className="qt-field">
        <label htmlFor="ntfy-topic">Topic</label>
        <div className="qt-input-row">
          <input
            id="ntfy-topic"
            className="qt-input qt-mono"
            type="text"
            value={topic}
            placeholder="generate a private topic"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setTopic(event.target.value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64))}
          />
          <button type="button" className="qt-button" onClick={() => void update({ generateTopic: true }, "generate")} disabled={busy !== null}>
            <Wand2 aria-hidden="true" /> Generate
          </button>
        </div>
        <p className="qt-fineprint">Anyone who knows this topic can read its alerts, so keep it random and don&apos;t reuse it elsewhere.</p>
      </div>

      <div className="qt-toggle-grid">
        <label className="qt-switch">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          <span>Phone notifications</span>
        </label>
        <label className="qt-switch">
          <input type="checkbox" checked={notifyTrades} onChange={(event) => setNotifyTrades(event.target.checked)} />
          <span>Paper trade entries &amp; exits</span>
        </label>
        <label className="qt-switch">
          <input type="checkbox" checked={notifySignals} onChange={(event) => setNotifySignals(event.target.checked)} />
          <span>New A/B-grade signal confirmations</span>
        </label>
        <label className="qt-select-label" htmlFor="ntfy-min-grade">
          <span>Minimum grade for signal alerts</span>
          <select id="ntfy-min-grade" className="qt-select" value={minGrade} onChange={(event) => setMinGrade(event.target.value === "B" ? "B" : "A")}>
            <option value="A">A-grade only</option>
            <option value="B">A or B grade</option>
          </select>
        </label>
      </div>

      <div className="qt-button-row">
        <button type="button" className="qt-button is-primary" onClick={handleSave} disabled={busy !== null}>
          {busy === "save" ? "Saving…" : "Save settings"}
        </button>
        <button type="button" className="qt-button" onClick={() => void sendTest()} disabled={busy !== null}>
          <Send aria-hidden="true" /> {busy === "test" ? "Sending…" : "Send test push"}
        </button>
      </div>
      {message && (
        <div className={`qt-banner ${message.tone === "ok" ? "is-ok" : "is-error"}`} role="status">
          {message.text}
        </div>
      )}

      <h3 className="qt-subhead">Recent alerts</h3>
      {!data?.alerts.length ? (
        <p className="qt-empty-line">No alerts have been triggered yet. Paper trades and confirmed A/B signals will appear here.</p>
      ) : (
        <div className="qt-table-wrap">
          <table className="qt-table qt-compact-table">
            <caption className="sr-only">Recent notification log</caption>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Kind</th>
                <th scope="col">Alert</th>
                <th scope="col">Push</th>
              </tr>
            </thead>
            <tbody>
              {data.alerts.slice(0, 8).map((alert) => (
                <tr key={alert.id}>
                  <td className="qt-mono">{fmtDateTime(alert.created_at)}</td>
                  <td>{alert.kind}</td>
                  <td>
                    <strong className="qt-alert-title">{alert.title}</strong>
                    {alert.error && <span className="qt-muted"> — {alert.error}</span>}
                  </td>
                  <td>
                    <span className="qt-inline-status">
                      <Dot tone={alert.ok ? "long" : "neutral"} />
                      {alert.ok ? "Delivered" : alert.channel === "none" ? "Skipped" : "Failed"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
