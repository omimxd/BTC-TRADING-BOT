import crypto from "node:crypto"
import { getDb, getSetting, setSetting } from "@/lib/db"

export type NotificationSettings = {
  enabled: boolean
  topic: string | null
  notifySignals: boolean
  notifyTrades: boolean
  minGrade: "A" | "B"
}

export const NTFY_TOPIC_PATTERN = /^[A-Za-z0-9_-]{4,64}$/

export function getNotificationSettings(): NotificationSettings {
  return {
    enabled: getSetting("ntfy_enabled") === "true",
    topic: getSetting("ntfy_topic"),
    notifySignals: getSetting("ntfy_signals") !== "false",
    notifyTrades: getSetting("ntfy_trades") !== "false",
    minGrade: getSetting("ntfy_min_grade") === "B" ? "B" : "A",
  }
}

export function saveNotificationSettings(input: Partial<NotificationSettings>): NotificationSettings {
  if (typeof input.enabled === "boolean") setSetting("ntfy_enabled", input.enabled ? "true" : "false")
  if (input.topic !== undefined) {
    const topic = (input.topic ?? "").trim()
    if (topic && !NTFY_TOPIC_PATTERN.test(topic)) {
      throw new Error("Topic must be 4–64 characters: letters, numbers, hyphen or underscore only.")
    }
    setSetting("ntfy_topic", topic)
  }
  if (typeof input.notifySignals === "boolean") setSetting("ntfy_signals", input.notifySignals ? "true" : "false")
  if (typeof input.notifyTrades === "boolean") setSetting("ntfy_trades", input.notifyTrades ? "true" : "false")
  if (input.minGrade === "A" || input.minGrade === "B") setSetting("ntfy_min_grade", input.minGrade)
  return getNotificationSettings()
}

/** Generates an unguessable ntfy topic so the phone channel is not readable by others. */
export function generateTopic(): string {
  return `signal-btc-${crypto.randomBytes(8).toString("hex")}`
}

export type NotificationInput = {
  title: string
  body: string
  kind: "signal" | "trade" | "test" | "system"
  priority?: 1 | 2 | 3 | 4 | 5
  tags?: string[]
}

export type NotificationResult = {
  sent: boolean
  ok: boolean
  error?: string
}

const NTFY_SERVER = "https://ntfy.sh"

export async function sendPhoneNotification(input: NotificationInput): Promise<NotificationResult> {
  const db = getDb()
  const settings = getNotificationSettings()
  const log = (ok: boolean, error?: string, channel = "ntfy") => {
    db.prepare(
      "INSERT INTO alert_log (created_at, kind, title, body, channel, ok, error) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(Date.now(), input.kind, input.title, input.body, channel, ok ? 1 : 0, error ?? null)
  }

  if (!settings.enabled || !settings.topic) {
    log(false, "Phone notifications are disabled or no topic is set", "none")
    return { sent: false, ok: false, error: "Phone notifications are disabled or no topic is set" }
  }

  try {
    const response = await fetch(NTFY_SERVER, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: settings.topic,
        title: input.title,
        message: input.body,
        priority: input.priority ?? (input.kind === "trade" ? 4 : 3),
        tags: input.tags ?? [],
      }),
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) {
      const text = (await response.text().catch(() => "")).slice(0, 200)
      log(false, `ntfy responded ${response.status}: ${text}`)
      return { sent: true, ok: false, error: `ntfy responded ${response.status}` }
    }
    log(true)
    return { sent: true, ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown ntfy error"
    log(false, message)
    return { sent: true, ok: false, error: message }
  }
}

export type AlertLogRow = {
  id: number
  created_at: number
  kind: string
  title: string
  body: string
  channel: string
  ok: number
  error: string | null
}

export function getRecentAlerts(limit = 25): AlertLogRow[] {
  return getDb()
    .prepare("SELECT id, created_at, kind, title, body, channel, ok, error FROM alert_log ORDER BY id DESC LIMIT ?")
    .all(limit) as AlertLogRow[]
}

export async function sendTestNotification() {
  return sendPhoneNotification({
    title: "signal. test alert",
    body: "Phone notifications are connected. You will get trade and signal alerts here.",
    kind: "test",
    priority: 3,
    tags: ["bell"],
  })
}
