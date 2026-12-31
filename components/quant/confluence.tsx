"use client"

import { Minus, TrendingDown, TrendingUp } from "lucide-react"
import type { ConfluenceResult, TradePlan } from "@/lib/quant/analysis"
import type { MlPrediction } from "@/lib/quant/model"
import {
  Dot,
  Panel,
  Tag,
  fmtNum,
  fmtPrice,
  fmtProb,
  fmtTime,
  fmtUsd,
  toneFromDirection,
  type Tone,
} from "./ui"

function DirectionIcon({ tone }: { tone: Tone }) {
  if (tone === "long") return <TrendingUp aria-hidden="true" />
  if (tone === "short") return <TrendingDown aria-hidden="true" />
  return <Minus aria-hidden="true" />
}

export function confluenceLabel(direction: ConfluenceResult["direction"]) {
  if (direction === "long") return "LONG BIAS"
  if (direction === "short") return "SHORT BIAS"
  return "STAND ASIDE"
}

export function mlAgreesWithConfluence(confluence: ConfluenceResult, prediction: MlPrediction) {
  if (confluence.direction === "long") return prediction.direction === "up"
  if (confluence.direction === "short") return prediction.direction === "down"
  return false
}

export function ConfluenceCard({
  confluence,
  prediction,
}: {
  confluence: ConfluenceResult
  prediction: MlPrediction
}) {
  const tone = toneFromDirection(confluence.direction)
  const agrees = mlAgreesWithConfluence(confluence, prediction)
  const activeFactors = [...confluence.factors].sort((a, b) => {
    const score = (f: (typeof confluence.factors)[number]) =>
      f.active === "long" ? f.longPoints : f.active === "short" ? f.shortPoints : 0
    return score(b) - score(a)
  })

  return (
    <Panel
      kicker="CONFLUENCE ENGINE · 15M / 1H / 4H"
      title="Signal confluence"
      action={<Tag tone={tone}>{confluence.grade}-GRADE</Tag>}
      className="qt-confluence"
    >
      <div className={`qt-callout qt-callout-${tone}`}>
        <div className="qt-callout-icon">
          <DirectionIcon tone={tone} />
        </div>
        <div>
          <div className="qt-callout-kicker">CONFLUENCE READ</div>
          <div className="qt-callout-title">{confluenceLabel(confluence.direction)}</div>
        </div>
        <div className="qt-callout-score">
          {confluence.confidence}
          <span>/100</span>
        </div>
      </div>

      <p className="qt-summary">{confluence.summary}</p>

      <div className="qt-duel" aria-label={`Long score ${confluence.longScore}, short score ${confluence.shortScore}`}>
        <div className="qt-duel-labels">
          <span className="qt-long-text">LONG {confluence.longScore}</span>
          <span className="qt-muted">BULLISH VS BEARISH WEIGHT</span>
          <span className="qt-short-text">SHORT {confluence.shortScore}</span>
        </div>
        <div className="qt-duel-track">
          <span className="qt-duel-long" style={{ width: `${Math.min(100, confluence.longScore)}%` }} />
          <span className="qt-duel-short" style={{ width: `${Math.min(100, confluence.shortScore)}%` }} />
        </div>
      </div>

      <div className={`qt-model-gate ${agrees ? "is-ok" : ""}`}>
        <Dot tone={agrees ? (tone === "neutral" ? "neutral" : tone) : "warn"} />
        <span>
          XGBoost 48h forecast{" "}
          <strong>
            {prediction.direction === "neutral"
              ? "sees chop"
              : `leans ${prediction.direction} (${fmtProb(prediction.confidence)})`}
          </strong>{" "}
          — {agrees ? "confirms the confluence read." : "does not confirm; paper entries stay blocked."}
        </span>
      </div>

      <h3 className="qt-subhead">Factor breakdown</h3>
      <ul className="qt-factors">
        {activeFactors.map((factor) => {
          const points =
            factor.active === "long" ? factor.longPoints : factor.active === "short" ? factor.shortPoints : 0
          const pct = factor.weight > 0 ? Math.round((points / factor.weight) * 100) : 0
          return (
            <li key={factor.id} className="qt-factor">
              <div className="qt-factor-main">
                <span className="qt-factor-label">{factor.label}</span>
                <span className="qt-factor-detail">{factor.detail}</span>
              </div>
              <div className="qt-factor-meter" aria-hidden="true">
                <span className={`qt-meter-fill qt-meter-${factor.active}`} style={{ width: `${pct}%` }} />
              </div>
              <span className="qt-factor-points">
                {points}/{factor.weight}
              </span>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

export function TradePlanCard({
  plan,
  price,
  direction,
  grade,
}: {
  plan: TradePlan | null
  price: number
  direction: ConfluenceResult["direction"]
  grade: ConfluenceResult["grade"]
}) {
  return (
    <Panel
      kicker="TRADE PLAN"
      title={plan ? `${plan.side === "long" ? "Long" : "Short"} setup` : "No setup yet"}
      action={plan ? <Tag tone={toneFromDirection(plan.side)}>{grade}-GRADE</Tag> : undefined}
      className="qt-plan"
    >
      {!plan ? (
        <div className="qt-empty">
          <p>
            Confluence is below the action threshold. The engine needs a directional score of at least 45 with a
            12-point lead before it publishes entry, stop and targets.
          </p>
          <div className="qt-empty-meta">
            <span>Last price</span>
            <strong>{fmtPrice(price)}</strong>
          </div>
        </div>
      ) : (
        <>
          <div className="qt-plan-grid">
            <div>
              <span>Entry</span>
              <strong>{fmtPrice(plan.entry)}</strong>
            </div>
            <div>
              <span>Stop loss</span>
              <strong className="qt-short-text">{fmtPrice(plan.stop)}</strong>
            </div>
            <div>
              <span>Target 1</span>
              <strong className="qt-long-text">{fmtPrice(plan.target1)}</strong>
            </div>
            <div>
              <span>Target 2 (2R)</span>
              <strong>{fmtPrice(plan.target2)}</strong>
            </div>
            <div>
              <span>Risk / unit</span>
              <strong>{fmtUsd(plan.risk, 0)}</strong>
            </div>
            <div>
              <span>Reward : risk</span>
              <strong>{fmtNum(plan.riskReward, 2)} : 1</strong>
            </div>
          </div>
          <dl className="qt-plan-basis">
            <div>
              <dt>Stop basis</dt>
              <dd>{plan.stopBasis}</dd>
            </div>
            <div>
              <dt>Target basis</dt>
              <dd>{plan.targetBasis}</dd>
            </div>
          </dl>
          <p className="qt-plan-note">
            Levels are published only while confluence is directional ({direction === "neutral" ? "neutral" : `${direction}, ${grade}-grade`}) and are measured from
            the last closed 1h candle at {fmtPrice(price)}.
          </p>
        </>
      )}
    </Panel>
  )
}

export function ForecastCard({ prediction }: { prediction: MlPrediction }) {
  const tone = toneFromDirection(prediction.direction === "up" ? "long" : prediction.direction === "down" ? "short" : "neutral")
  const rows: { key: "down" | "flat" | "up"; label: string; tone: Tone }[] = [
    { key: "up", label: "Up", tone: "long" },
    { key: "flat", label: "Flat", tone: "neutral" },
    { key: "down", label: "Down", tone: "short" },
  ]
  const maxGain = Math.max(...prediction.topFeatures.map((f) => f.gain), 1)

  return (
    <Panel
      kicker={`XGBOOST · ${prediction.horizonBars}H FORECAST`}
      title="Model probabilities"
      action={<Tag tone={tone}>{prediction.isStrongSignal ? "STRONG SIGNAL" : "NO STRONG EDGE"}</Tag>}
      className="qt-forecast"
    >
      <p className="qt-summary">{prediction.summary}</p>
      <div className="qt-prob-list">
        {rows.map((row) => {
          const value = prediction.probabilities[row.key]
          const isTop = prediction.probabilities[row.key] === prediction.confidence
          return (
            <div key={row.key} className={`qt-prob-row ${isTop ? "is-top" : ""}`}>
              <span className="qt-prob-label">{row.label}</span>
              <div className="qt-prob-track" aria-hidden="true">
                <span className={`qt-prob-fill qt-prob-${row.tone}`} style={{ width: `${value * 100}%` }} />
              </div>
              <span className="qt-prob-value">{fmtProb(value)}</span>
            </div>
          )
        })}
      </div>
      <div className="qt-kv-row">
        <div>
          <span>Direction</span>
          <strong className={`qt-${tone}-text`}>{prediction.direction.toUpperCase()}</strong>
        </div>
        <div>
          <span>Confidence</span>
          <strong>{fmtProb(prediction.confidence)}</strong>
        </div>
        <div>
          <span>Up − down edge</span>
          <strong>{prediction.edge >= 0 ? "+" : "−"}{fmtProb(Math.abs(prediction.edge))}</strong>
        </div>
      </div>
      <div className="qt-prob-foot">
        <span>
          Evaluated on the closed 1h bar at {fmtTime(prediction.asOf)} UTC · {fmtPrice(prediction.price)}.
        </span>
        <span>
          {prediction.isStrongSignal
            ? "Clears the 45% confidence threshold used for entries."
            : "Below the 45% action threshold — informational only."}
        </span>
      </div>

      <h3 className="qt-subhead">Top drivers (global gain)</h3>
      <ul className="qt-drivers">
        {prediction.topFeatures.slice(0, 5).map((feature) => (
          <li key={feature.feature}>
            <span className="qt-driver-name">{feature.feature}</span>
            <span className="qt-driver-track" aria-hidden="true">
              <span style={{ width: `${Math.max(4, (feature.gain / maxGain) * 100)}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
