import type { Metadata } from "next"
import { QuantTerminal } from "@/components/quant/quant-terminal"

export const metadata: Metadata = {
  title: "Signal — Quant Terminal",
  description:
    "Multi-timeframe BTC/USD confluence, calibrated XGBoost 48h forecast, backtests, paper trading and phone alerts.",
}

export default function TerminalPage() {
  return <QuantTerminal />
}
