import fs from "node:fs"

type RawTree = {
  left_children: number[]
  right_children: number[]
  split_indices: number[]
  split_conditions: number[]
  base_weights: number[]
  default_left: number[]
}

type RawModel = {
  version: [number, number, number]
  learner: {
    learner_model_param: {
      base_score: string
      num_class: string
      num_feature: string
    }
    objective: { name: string }
    gradient_booster: {
      model: {
        trees: RawTree[]
        tree_info: number[]
        gbtree_model_param: { num_trees: string }
      }
    }
  }
}

export type XgbTree = {
  left: Int32Array
  right: Int32Array
  splitIndex: Int32Array
  splitCondition: Float32Array
  leafValue: Float64Array
  defaultLeft: Uint8Array
}

export type XgbModel = {
  trees: XgbTree[]
  treeClass: Int32Array
  numClass: number
  numFeature: number
  baseScore: number
  objective: string
  version: string
}

/**
 * Parses the JSON model exported by `booster.save_model("*.json")` (XGBoost 2.x)
 * so the exact same trained trees can serve predictions inside Next.js without Python.
 */
export function parseXgbJson(path: string): XgbModel {
  const raw = JSON.parse(fs.readFileSync(path, "utf8")) as RawModel
  const learner = raw.learner
  const booster = learner.gradient_booster.model
  const trees: XgbTree[] = booster.trees.map((t) => {
    const n = t.left_children.length
    const leafValue = new Float64Array(n)
    for (let i = 0; i < n; i += 1) {
      leafValue[i] = t.left_children[i] === -1 ? t.split_conditions[i] : t.base_weights[i]
    }
    return {
      left: Int32Array.from(t.left_children),
      right: Int32Array.from(t.right_children),
      splitIndex: Int32Array.from(t.split_indices),
      // JSON prints float32 thresholds in shortest form; round to float32 to match training semantics.
      splitCondition: Float32Array.from(t.split_conditions),
      leafValue,
      defaultLeft: Uint8Array.from(t.default_left),
    }
  })
  return {
    trees,
    treeClass: Int32Array.from(booster.tree_info),
    numClass: Number(learner.learner_model_param.num_class),
    numFeature: Number(learner.learner_model_param.num_feature),
    baseScore: Number(learner.learner_model_param.base_score),
    objective: learner.objective.name,
    version: raw.version.join("."),
  }
}

/**
 * XGBoost was trained on float32 inputs, so features are rounded to float32 before
 * traversing splits. Without this, values sitting exactly on a split threshold (common
 * for cyclical time features) can fall down a different branch than during training.
 */
export function predictMargins(model: XgbModel, features: number[]): number[] {
  const margins = new Array<number>(model.numClass).fill(model.baseScore)
  for (let t = 0; t < model.trees.length; t += 1) {
    const tree = model.trees[t]
    let node = 0
    while (tree.left[node] !== -1) {
      const raw = features[tree.splitIndex[node]]
      const feature = raw === undefined ? Number.NaN : Math.fround(raw)
      const goLeft =
        Number.isNaN(feature) ? tree.defaultLeft[node] === 1 : feature < tree.splitCondition[node]
      node = goLeft ? tree.left[node] : tree.right[node]
    }
    const cls = model.treeClass[t]
    margins[cls] += tree.leafValue[node]
  }
  return margins
}

export function softmaxWithTemperature(margins: number[], temperature: number): number[] {
  const t = temperature > 0 ? temperature : 1
  const scaled = margins.map((m) => m / t)
  const max = Math.max(...scaled)
  const exps = scaled.map((m) => Math.exp(m - max))
  const sum = exps.reduce((a, b) => a + b, 0)
  return exps.map((e) => e / sum)
}
