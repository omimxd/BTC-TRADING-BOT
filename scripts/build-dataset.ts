import fs from "node:fs"
import path from "node:path"
import {
  FEATURE_NAMES,
  ML_CLASSES,
  ML_HORIZON,
  buildFeatureTable,
  labelledRows,
} from "../lib/quant/features"
import { computeSeries } from "../lib/quant/indicators"
import { loadCandles } from "../lib/quant/store"

function main() {
  const candles = loadCandles("1h")
  if (candles.length < 1000) {
    throw new Error(`Not enough 1h candles to build a dataset (${candles.length})`)
  }
  const series = computeSeries(candles)
  const table = buildFeatureTable(candles, series)
  const rows = labelledRows(table)
  const outDir = path.join(process.cwd(), "data")
  fs.mkdirSync(outDir, { recursive: true })
  const file = path.join(outDir, "dataset.csv")
  const header = ["time", ...FEATURE_NAMES, "label", "fwd_ret"].join(",")
  const lines = [header]
  for (const row of rows) {
    lines.push([row.time, ...row.features, row.label, Number(row.forwardReturn.toFixed(8))].join(","))
  }
  fs.writeFileSync(file, lines.join("\n"))

  const counts = [0, 0, 0]
  for (const row of rows) counts[row.label] += 1
  const first = new Date(rows[0].time * 1000).toISOString()
  const last = new Date(rows[rows.length - 1].time * 1000).toISOString()
  console.log(`[dataset] wrote ${rows.length} rows × ${FEATURE_NAMES.length} features to ${file}`)
  console.log(`[dataset] range ${first} → ${last}, horizon ${ML_HORIZON}h`)
  console.log(
    `[dataset] class balance: ` +
      ML_CLASSES.map((c, i) => `${c} ${counts[i]} (${((counts[i] / rows.length) * 100).toFixed(1)}%)`).join(", "),
  )
}

main()
