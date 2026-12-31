import Database from "better-sqlite3"
import fs from "node:fs"
import path from "node:path"
import { seedDatabaseIfEmpty } from "./quant/seed"

const DB_PATH =
  process.env.QUANT_DB_PATH ??
  (process.env.VERCEL ? "/tmp/quant.db" : path.join(process.cwd(), "data", "quant.db"))

type GlobalDb = typeof globalThis & { __quantDb?: Database.Database }

export function getDb(): Database.Database {
  const g = globalThis as GlobalDb
  if (g.__quantDb) return g.__quantDb

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
  const db = new Database(DB_PATH)
  db.pragma("journal_mode = WAL")
  db.pragma("busy_timeout = 5000")
  db.pragma("synchronous = NORMAL")
  initSchema(db)
  seedDatabaseIfEmpty(db)
  g.__quantDb = db
  return db
}

function initSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS candles (
      timeframe TEXT NOT NULL,
      time INTEGER NOT NULL,
      open REAL NOT NULL,
      high REAL NOT NULL,
      low REAL NOT NULL,
      close REAL NOT NULL,
      volume REAL NOT NULL,
      PRIMARY KEY (timeframe, time)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS ingest_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timeframe TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      requested INTEGER DEFAULT 0,
      inserted INTEGER DEFAULT 0,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS quality_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backtests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      \`key\` TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prediction_log (
      time INTEGER NOT NULL,
      timeframe TEXT NOT NULL,
      p_up REAL NOT NULL,
      p_flat REAL NOT NULL,
      p_down REAL NOT NULL,
      confidence REAL NOT NULL,
      direction TEXT NOT NULL,
      grade TEXT,
      price REAL NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (time, timeframe)
    );

    CREATE TABLE IF NOT EXISTS paper_account (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      starting_cash REAL NOT NULL,
      cash REAL NOT NULL,
      position TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS paper_trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      opened_at INTEGER NOT NULL,
      closed_at INTEGER,
      side TEXT NOT NULL,
      qty REAL NOT NULL,
      entry REAL NOT NULL,
      exit REAL,
      stop REAL NOT NULL,
      target REAL NOT NULL,
      fee REAL NOT NULL,
      pnl REAL,
      pnl_pct REAL,
      grade TEXT,
      confidence REAL,
      reason TEXT,
      exit_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS paper_equity (
      time INTEGER PRIMARY KEY,
      equity REAL NOT NULL,
      price REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alert_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      channel TEXT NOT NULL,
      ok INTEGER NOT NULL,
      error TEXT
    );
  `)
}

export function getSetting(key: string): string | null {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined
  return row?.value ?? null
}

export function setSetting(key: string, value: string) {
  getDb()
    .prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, value)
}

export { DB_PATH }
