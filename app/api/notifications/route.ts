import { NextResponse } from "next/server"
import {
  generateTopic,
  getNotificationSettings,
  getRecentAlerts,
  saveNotificationSettings,
  sendTestNotification,
  type NotificationSettings,
} from "@/lib/quant/notifications"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  return NextResponse.json(
    { settings: getNotificationSettings(), alerts: getRecentAlerts(25) },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>
    if (body.generateTopic === true) {
      saveNotificationSettings({ topic: generateTopic() })
    }
    const input: Partial<NotificationSettings> = {}
    if (typeof body.enabled === "boolean") input.enabled = body.enabled
    if (typeof body.topic === "string") input.topic = body.topic
    if (typeof body.notifySignals === "boolean") input.notifySignals = body.notifySignals
    if (typeof body.notifyTrades === "boolean") input.notifyTrades = body.notifyTrades
    if (body.minGrade === "A" || body.minGrade === "B") input.minGrade = body.minGrade
    const settings = saveNotificationSettings(input)
    return NextResponse.json({ settings, alerts: getRecentAlerts(25) }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save notification settings"
    return NextResponse.json({ error: message }, { status: 400 })
  }
}

export async function POST() {
  const result = await sendTestNotification()
  return NextResponse.json(
    { result, settings: getNotificationSettings(), alerts: getRecentAlerts(25) },
    { headers: { "Cache-Control": "no-store" } },
  )
}
