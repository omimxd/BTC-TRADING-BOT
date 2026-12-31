import fs from "node:fs"
import path from "node:path"
import { parseXgbJson, predictMargins, softmaxWithTemperature } from "../lib/quant/xgb"

const root = process.cwd()
const model = parseXgbJson(path.join(root, "models", "xgb_v1.json"))
const meta = JSON.parse(fs.readFileSync(path.join(root, "models", "model_meta.json"), "utf8"))
const parity = JSON.parse(fs.readFileSync(path.join(root, "models", "parity_check.json"), "utf8")) as {
  rows: { features: number[]; logits: number[]; probabilities: number[] }[]
}

let maxLogitDiffNoBase = 0
let maxLogitDiffLogBase = 0
let maxProbDiff = 0
const first = parity.rows[0]
const tsMargins = predictMargins(model, first.features)

console.log("base_score:", model.baseScore, "objective:", model.objective, "trees:", model.trees.length)
console.log("python logits[0]:", first.logits)
console.log("ts margins[0]:   ", tsMargins.map((v) => Number(v.toFixed(6))))
console.log("diff (ts - py):  ", tsMargins.map((v, i) => Number((v - first.logits[i]).toFixed(6))))

for (const row of parity.rows) {
  const margins = predictMargins(model, row.features)
  for (let c = 0; c < model.numClass; c += 1) {
    maxLogitDiffNoBase = Math.max(maxLogitDiffNoBase, Math.abs(margins[c] - row.logits[c]))
    maxLogitDiffLogBase = Math.max(
      maxLogitDiffLogBase,
      Math.abs(margins[c] + Math.log(model.baseScore) - row.logits[c]),
    )
  }
  const probs = softmaxWithTemperature(margins, meta.temperature)
  for (let c = 0; c < model.numClass; c += 1) {
    maxProbDiff = Math.max(maxProbDiff, Math.abs(probs[c] - row.probabilities[c]))
  }
}

console.log("max |logit diff| without base:", maxLogitDiffNoBase.toExponential(3))
console.log("max |logit diff| with log(base):", maxLogitDiffLogBase.toExponential(3))
console.log("max |prob diff| (calibrated):", maxProbDiff.toExponential(3))
