"use client"

import type { ReactNode } from "react"

export type Tone = "long" | "short" | "neutral"

export function toneFromDirection(direction: string | null | undefined): Tone {
  if (direction === "long" || direction === "up" || direction === "bullish") return "long"
  if (direction === "short" || direction === "down" || direction === "bearish") return "short"
  return "neutral"
}

export function toneClass(prefix: string, tone: Tone) {
  return `${prefix} ${prefix}-${tone}`
}

export function Panel({
  kicker,
  title,
  subtitle,
  action,
  children,
  className = "",
  id,
}: {
  kicker?: string
  title?: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section className={`qt-panel ${className}`} id={id}>
      {(kicker || title || action) && (
        <header className="qt-panel-head">
          <div>
            {kicker && <div className="qt-kicker">{kicker}</div>}
            {title && <h2 className="qt-title">{title}</h2>}
            {subtitle && <p className="qt-subtitle">{subtitle}</p>}
          </div>
          {action && <div className="qt-panel-action">{action}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export function Tag({ tone = "neutral", children }: { tone?: Tone | "warn"; children: ReactNode }) {
  return <span className={`qt-tag qt-tag-${tone}`}>{children}</span>
}

export function Dot({ tone = "neutral" }: { tone?: Tone | "warn" }) {
  return <span className={`qt-dot qt-dot-${tone}`} aria-hidden="true" />
}

export function fmtUsd(value: number | null | undefined, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function fmtSignedUsd(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  const sign = value >= 0 ? "+" : "−"
  return `${sign}${fmtUsd(Math.abs(value), digits)}`
}

export function fmtPct(value: number | null | undefined, digits = 1, signed = true) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  const sign = signed ? (value >= 0 ? "+" : "−") : ""
  return `${sign}${Math.abs(value).toFixed(digits)}%`
}

export function fmtProb(value: number | null | undefined, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return `${(value * 100).toFixed(digits)}%`
}

export function fmtNum(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function fmtPrice(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return `$${Math.round(value).toLocaleString("en-US")}`
}

export function fmtTime(sec: number, opts: { date?: boolean; seconds?: boolean } = {}) {
  const { date = true, seconds = false } = opts
  return new Date(sec * 1000).toLocaleString("en-US", {
    month: date ? "short" : undefined,
    day: date ? "numeric" : undefined,
    hour: "2-digit",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    hour12: false,
    timeZone: "UTC",
  })
}

export function fmtDateTime(ms: number) {
  return new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "UTC",
  })
}

export function fmtAge(ms: number, now = Date.now()) {
  const diff = Math.max(0, now - ms)
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
