import { runBacktests, saveBacktestReport } from "../lib/quant/backtest"
import { runQualityChecks } from "../lib/quant/quality"

const report = runBacktests()
saveBacktestReport(report)
runQualityChecks()

const line = (name: string, r: (typeof report)["rule"]) =>
  `[backtest] ${name.padEnd(22)} ret ${r.metrics.totalReturnPct.toFixed(2).padStart(7)}% | buy&hold ${r.metrics.buyHoldReturnPct.toFixed(2).padStart(7)}% | trades ${String(r.metrics.trades).padStart(4)} | win ${r.metrics.winRate ?? "n/a"}% | maxDD ${r.metrics.maxDrawdownPct.toFixed(1)}% | PF ${r.metrics.profitFactor ?? "inf"}`

console.log(line("rules (full history)", report.rule))
console.log(line("rules (OOS)", report.oos.rule))
console.log(line("xgboost (OOS)", report.oos.ml))
console.log(line("combined (OOS)", report.oos.combined))
