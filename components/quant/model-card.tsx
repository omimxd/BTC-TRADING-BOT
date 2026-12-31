"use client"

import type { ModelMeta } from "@/lib/quant/model"
import { Panel, Tag, fmtNum, fmtTime } from "./ui"

const CLASSES = ["Down", "Flat", "Up"]

function MetricCell({
  label,
  test,
  validation,
  hint,
}: {
  label: string
  test: string
  validation: string
  hint?: string
}) {
  return (
    <div className="qt-metric-cell">
      <span className="qt-metric-name">{label}</span>
      <strong className="qt-metric-test">{test}</strong>
      <span className="qt-metric-val">val {validation}</span>
      {hint && <span className="qt-metric-hint">{hint}</span>}
    </div>
  )
}

export function ModelCard({ meta }: { meta: ModelMeta }) {
  const { validation, test, baseline } = meta
  const maxGain = Math.max(...meta.importance.map((f) => f.gain), 1)
  const minBin = Math.min(...test.calibration.map((b) => b.avgConfidence), 1)

  return (
    <Panel
      id="model"
      kicker="MODEL VALIDATION & CALIBRATION"
      title="XGBoost 48h direction model"
      subtitle={`Three-class classifier (down / flat / up) on ${meta.features.length} causal 1h features. Chronological 70 / 15 / 15 split with a ${meta.horizonBars}-bar embargo between segments.`}
      action={<Tag tone="neutral">{meta.version}</Tag>}
      className="qt-model-panel"
    >
      <div className="qt-split-strip">
        {(["train", "validation", "test"] as const).map((key) => {
          const split = meta.splits[key]
          return (
            <div key={key} className={`qt-split ${key === "test" ? "is-test" : ""}`}>
              <span>{key === "validation" ? "Validation" : key === "train" ? "Train" : "Held-out test"}</span>
              <strong>{split.rows.toLocaleString("en-US")} bars</strong>
              <span className="qt-muted">
                {fmtTime(split.from, { date: true })} → {fmtTime(split.to, { date: true })}
              </span>
            </div>
          )
        })}
      </div>

      <div className="qt-metric-grid">
        <MetricCell
          label="Accuracy"
          test={`${(test.accuracy * 100).toFixed(1)}%`}
          validation={`${(validation.accuracy * 100).toFixed(1)}%`}
          hint={`Majority-class baseline ${(baseline.majorityAccuracy * 100).toFixed(1)}%`}
        />
        <MetricCell label="Macro F1" test={fmtNum(test.macroF1, 3)} validation={fmtNum(validation.macroF1, 3)} />
        <MetricCell
          label="Log loss"
          test={fmtNum(test.logLoss, 4)}
          validation={fmtNum(validation.logLoss, 4)}
          hint={`Uncalibrated test ${fmtNum(meta.testUncalibrated.logLoss, 4)} · T = ${fmtNum(meta.temperature, 3)}`}
        />
        <MetricCell label="Brier (multiclass)" test={fmtNum(test.brier, 4)} validation={fmtNum(validation.brier, 4)} />
        <MetricCell
          label="Expected calibration error"
          test={`${(test.ece * 100).toFixed(1)}%`}
          validation={`${(validation.ece * 100).toFixed(1)}%`}
          hint="Lower is better — confidence matches realised hit rate"
        />
        <MetricCell
          label="Boosting rounds"
          test={`${meta.numBoostedRounds} trees`}
          validation={`best iter ${meta.bestIteration}`}
          hint={`${meta.features.length} features · ${meta.numBoostedRounds / 3} rounds × 3 classes`}
        />
      </div>

      <div className="qt-model-columns">
        <div>
          <h3 className="qt-subhead">Reliability on held-out test set</h3>
          <table className="qt-table qt-compact-table">
            <caption className="sr-only">Calibration bins on the out-of-sample test window</caption>
            <thead>
              <tr>
                <th scope="col">Confidence bin</th>
                <th scope="col">Signals</th>
                <th scope="col">Predicted</th>
                <th scope="col">Realised</th>
              </tr>
            </thead>
            <tbody>
              {test.calibration.map((bin) => (
                <tr key={bin.bin}>
                  <th scope="row" className="qt-mono">{bin.bin}</th>
                  <td className="qt-mono">{bin.count.toLocaleString("en-US")}</td>
                  <td className="qt-mono">{(bin.avgConfidence * 100).toFixed(1)}%</td>
                  <td>
                    <span className="qt-inline-bar" aria-hidden="true">
                      <span style={{ width: `${(bin.accuracy / Math.max(minBin + 0.2, 0.8)) * 100}%` }} />
                    </span>
                    <span className="qt-mono">{(bin.accuracy * 100).toFixed(1)}%</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="qt-subhead">Confusion matrix · test set</h3>
          <table className="qt-table qt-confusion">
            <caption className="sr-only">Confusion matrix: rows are realised outcomes, columns are model predictions</caption>
            <thead>
              <tr>
                <th scope="col">Actual ↓ / Pred →</th>
                {CLASSES.map((c) => (
                  <th scope="col" key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {test.confusion.map((row, i) => (
                <tr key={CLASSES[i]}>
                  <th scope="row">{CLASSES[i]}</th>
                  {row.map((value, j) => (
                    <td key={j} className={i === j ? "qt-diag" : ""}>{value.toLocaleString("en-US")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          <h3 className="qt-subhead">Directional edge by confidence</h3>
          <table className="qt-table qt-compact-table">
            <caption className="sr-only">Directional hit rate and forward returns by probability threshold</caption>
            <thead>
              <tr>
                <th scope="col">Threshold</th>
                <th scope="col">Signals</th>
                <th scope="col">Hit rate</th>
                <th scope="col">Avg 48h move</th>
              </tr>
            </thead>
            <tbody>
              {test.directionalEdge.map((row) => (
                <tr key={row.threshold}>
                  <th scope="row" className="qt-mono">≥ {(row.threshold * 100).toFixed(0)}%</th>
                  <td className="qt-mono">{row.signals?.toLocaleString("en-US") ?? "0"}</td>
                  <td className="qt-mono">{row.hitRate === undefined ? "—" : `${(row.hitRate * 100).toFixed(1)}%`}</td>
                  <td className="qt-mono">
                    {row.avgDirectionalReturnPct === undefined ? "—" : `${row.avgDirectionalReturnPct >= 0 ? "+" : "−"}${Math.abs(row.avgDirectionalReturnPct).toFixed(2)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="qt-fineprint">
            Weighted by realised 48h forward returns on the held-out window. Win rate above 50% is necessary but not
            sufficient — fees and stop-outs are applied in the backtest below.
          </p>
        </div>
      </div>

      <h3 className="qt-subhead">Feature importance (gain)</h3>
      <ul className="qt-importance">
        {meta.importance.slice(0, 10).map((feature) => (
          <li key={feature.feature}>
            <span className="qt-driver-name">{feature.feature}</span>
            <span className="qt-driver-track" aria-hidden="true">
              <span style={{ width: `${Math.max(3, (feature.gain / maxGain) * 100)}%` }} />
            </span>
            <span className="qt-mono qt-importance-value">{fmtNum(feature.gain, 1)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
