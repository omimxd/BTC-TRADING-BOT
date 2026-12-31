#!/usr/bin/env python3
"""Train, calibrate and export the BTC 1h direction model (3-class XGBoost)."""

import json
import math
import os

import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, log_loss
from xgboost import DMatrix, XGBClassifier

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET = os.path.join(ROOT, "data", "dataset.csv")
MODELS = os.path.join(ROOT, "models")
os.makedirs(MODELS, exist_ok=True)

HORIZON = 48
CLASSES = ["down", "flat", "up"]
TRAIN_FRAC, VAL_FRAC = 0.70, 0.15
SEED = 42


def softmax_t(logits: np.ndarray, temperature: float) -> np.ndarray:
    z = logits / temperature
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def nll(probs: np.ndarray, y: np.ndarray) -> float:
    p = np.clip(probs[np.arange(len(y)), y], 1e-12, 1.0)
    return float(-np.mean(np.log(p)))


def multiclass_brier(probs: np.ndarray, y: np.ndarray) -> float:
    onehot = np.zeros_like(probs)
    onehot[np.arange(len(y)), y] = 1.0
    return float(np.mean(np.sum((probs - onehot) ** 2, axis=1)))


def reliability(probs: np.ndarray, y: np.ndarray, n_bins: int = 10):
    conf = probs.max(axis=1)
    pred = probs.argmax(axis=1)
    correct = (pred == y).astype(float)
    bins = []
    ece = 0.0
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    for i in range(n_bins):
        lo, hi = edges[i], edges[i + 1]
        mask = (conf > lo) & (conf <= hi) if i > 0 else (conf >= lo) & (conf <= hi)
        n = int(mask.sum())
        if n == 0:
            continue
        bin_conf = float(conf[mask].mean())
        bin_acc = float(correct[mask].mean())
        ece += (n / len(y)) * abs(bin_acc - bin_conf)
        bins.append(
            {
                "bin": f"{lo:.1f}-{hi:.1f}",
                "count": n,
                "avgConfidence": round(bin_conf, 4),
                "accuracy": round(bin_acc, 4),
            }
        )
    return bins, float(ece)


def metrics(probs: np.ndarray, y: np.ndarray, fwd: np.ndarray):
    pred = probs.argmax(axis=1)
    bins, ece = reliability(probs, y)
    out = {
        "accuracy": round(float(accuracy_score(y, pred)), 4),
        "macroF1": round(float(f1_score(y, pred, average="macro")), 4),
        "logLoss": round(nll(probs, y), 4),
        "brier": round(multiclass_brier(probs, y), 4),
        "ece": round(ece, 4),
        "confusion": confusion_matrix(y, pred, labels=[0, 1, 2]).tolist(),
        "calibration": bins,
    }
    directional = []
    for threshold in (0.35, 0.40, 0.45, 0.50):
        mask_up = (probs[:, 2] >= threshold) & (probs[:, 2] > probs[:, 1]) & (probs[:, 2] > probs[:, 0])
        mask_dn = (probs[:, 0] >= threshold) & (probs[:, 0] > probs[:, 1]) & (probs[:, 0] > probs[:, 2])
        mask = mask_up | mask_dn
        if mask.sum() == 0:
            directional.append({"threshold": threshold, "signals": 0})
            continue
        side = np.where(mask_up[mask], 1, -1)
        realized = fwd[mask]
        directional.append(
            {
                "threshold": threshold,
                "signals": int(mask.sum()),
                "signalRate": round(float(mask.sum() / len(y)), 4),
                "hitRate": round(float(np.mean(np.sign(realized) == side)), 4),
                "avgForwardReturnPct": round(float(np.mean(realized) * 100), 4),
                "avgDirectionalReturnPct": round(float(np.mean(realized * side) * 100), 4),
            }
        )
    out["directionalEdge"] = directional
    return out


def main():
    df = pd.read_csv(DATASET)
    feature_cols = [c for c in df.columns if c not in ("time", "label", "fwd_ret")]
    n = len(df)
    train_end = int(n * TRAIN_FRAC)
    val_end = int(n * (TRAIN_FRAC + VAL_FRAC))

    # Embargo `HORIZON` rows between splits: their labels peek into the next period.
    train_idx = np.arange(0, train_end - HORIZON)
    val_idx = np.arange(train_end, val_end - HORIZON)
    test_idx = np.arange(val_end, n)

    X = df[feature_cols].to_numpy(dtype=np.float32)
    y = df["label"].to_numpy(dtype=int)
    fwd = df["fwd_ret"].to_numpy(dtype=float)
    times = df["time"].to_numpy(dtype=np.int64)

    X_train, y_train = X[train_idx], y[train_idx]
    X_val, y_val = X[val_idx], y[val_idx]
    X_test, y_test = X[test_idx], y[test_idx]

    clf = XGBClassifier(
        objective="multi:softprob",
        num_class=3,
        n_estimators=900,
        learning_rate=0.03,
        max_depth=4,
        min_child_weight=10,
        subsample=0.8,
        colsample_bytree=0.8,
        reg_lambda=2.0,
        tree_method="hist",
        eval_metric="mlogloss",
        early_stopping_rounds=60,
        random_state=SEED,
        n_jobs=4,
    )
    clf.fit(X_train, y_train, eval_set=[(X_val, y_val)], verbose=False)
    booster = clf.get_booster()

    dval = DMatrix(X_val, feature_names=feature_cols)
    dtest = DMatrix(X_test, feature_names=feature_cols)
    val_logits = booster.predict(dval, output_margin=True)
    test_logits = booster.predict(dtest, output_margin=True)
    if val_logits.ndim == 1:
        val_logits = np.stack([-val_logits, np.zeros_like(val_logits), val_logits], axis=1)
        test_logits = np.stack([-test_logits, np.zeros_like(test_logits), test_logits], axis=1)

    res = minimize_scalar(
        lambda log_t: nll(softmax_t(val_logits, math.exp(log_t)), y_val),
        bounds=(-1.6, 1.6),
        method="bounded",
    )
    temperature = float(math.exp(res.x))
    val_probs = softmax_t(val_logits, temperature)
    test_probs = softmax_t(test_logits, temperature)
    raw_test_probs = softmax_t(test_logits, 1.0)

    baseline = {
        "majorityClass": int(np.bincount(y_train, minlength=3).argmax()),
        "majorityAccuracy": round(float(np.bincount(y_test, minlength=3).max() / len(y_test)), 4),
        "trainClassBalance": [int(v) for v in np.bincount(y_train, minlength=3)],
        "valClassBalance": [int(v) for v in np.bincount(y_val, minlength=3)],
        "testClassBalance": [int(v) for v in np.bincount(y_test, minlength=3)],
    }

    model_path = os.path.join(MODELS, "xgb_v1.json")
    booster.save_model(model_path)

    gain = booster.get_score(importance_type="gain")
    weight = booster.get_score(importance_type="weight")

    def lookup(scores: dict, col: str, index: int) -> float:
        # Models trained on numpy arrays expose features as f0..fN in the booster.
        if col in scores:
            return float(scores[col])
        return float(scores.get(f"f{index}", 0.0))

    importance = sorted(
        [
            {
                "feature": col,
                "gain": round(lookup(gain, col, i), 2),
                "splits": int(lookup(weight, col, i)),
            }
            for i, col in enumerate(feature_cols)
        ],
        key=lambda r: r["gain"],
        reverse=True,
    )

    oos = [
        {
            "time": int(t),
            "pDown": round(float(p[0]), 6),
            "pFlat": round(float(p[1]), 6),
            "pUp": round(float(p[2]), 6),
        }
        for t, p in zip(times[test_idx], test_probs)
    ]
    with open(os.path.join(MODELS, "oos_predictions.json"), "w") as fh:
        json.dump({"horizon": HORIZON, "rows": oos}, fh)

    parity_idx = test_idx[:8]
    parity = {
        "rows": [
            {
                "features": [float(v) for v in X[i]],
                "logits": [float(v) for v in test_logits[j]],
                "probabilities": [float(v) for v in test_probs[j]],
            }
            for j, i in enumerate(parity_idx)
        ]
    }
    with open(os.path.join(MODELS, "parity_check.json"), "w") as fh:
        json.dump(parity, fh, indent=1)

    meta = {
        "version": "xgb_v1",
        "objective": "multi:softprob",
        "createdAt": pd.Timestamp.utcnow().isoformat(),
        "features": feature_cols,
        "classes": CLASSES,
        "horizonBars": HORIZON,
        "horizonLabel": "48h direction, ±1.0 ATR barrier",
        "timeframe": "1h",
        "temperature": round(temperature, 6),
        "bestIteration": int(clf.best_iteration),
        "nEstimators": int(clf.n_estimators),
        "numBoostedRounds": int(booster.num_boosted_rounds()),
        "numFeatures": int(booster.num_features()),
        "splits": {
            "train": {"from": int(times[train_idx[0]]), "to": int(times[train_idx[-1]]), "rows": int(len(train_idx))},
            "validation": {"from": int(times[val_idx[0]]), "to": int(times[val_idx[-1]]), "rows": int(len(val_idx))},
            "test": {"from": int(times[test_idx[0]]), "to": int(times[test_idx[-1]]), "rows": int(len(test_idx))},
        },
        "validation": metrics(val_probs, y_val, fwd[val_idx]),
        "test": metrics(test_probs, y_test, fwd[test_idx]),
        "testUncalibrated": {
            "logLoss": round(nll(raw_test_probs, y_test), 4),
            "accuracy": round(float(accuracy_score(y_test, raw_test_probs.argmax(axis=1))), 4),
        },
        "baseline": baseline,
        "importance": importance,
        "modelFile": "models/xgb_v1.json",
        "oosFile": "models/oos_predictions.json",
    }
    with open(os.path.join(MODELS, "model_meta.json"), "w") as fh:
        json.dump(meta, fh, indent=2)

    print(f"[train] best_iteration={clf.best_iteration} rounds={booster.num_boosted_rounds()} temperature={temperature:.4f}")
    print(f"[train] baseline majority accuracy: {baseline['majorityAccuracy']}")
    print(f"[train] validation: {json.dumps({k: meta['validation'][k] for k in ('accuracy', 'macroF1', 'logLoss', 'brier', 'ece')})}")
    print(f"[train] test (calibrated): {json.dumps({k: meta['test'][k] for k in ('accuracy', 'macroF1', 'logLoss', 'brier', 'ece')})}")
    print(f"[train] test (uncalibrated): {json.dumps(meta['testUncalibrated'])}")
    print(f"[train] test confusion [down, flat, up]: {meta['test']['confusion']}")
    for row in meta["test"]["directionalEdge"]:
        print(f"[train] edge @ {row.get('threshold')}: {row}")
    print(f"[train] top features: {[(r['feature'], r['gain']) for r in importance[:8]]}")
    print(f"[train] wrote {model_path}, model_meta.json, oos_predictions.json, parity_check.json")


if __name__ == "__main__":
    main()
