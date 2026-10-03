// SQLite storage (Node's built-in node:sqlite). One file: $DATA_DIR/jobsnow.db
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";

fs.mkdirSync(config.dataDir, { recursive: true });
export const DB_PATH = path.join(config.dataDir, "jobsnow.db");
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY,
    run_at TEXT NOT NULL,
    window_start TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'scan',
    health TEXT NOT NULL DEFAULT '[]'
  );
  CREATE TABLE IF NOT EXISTS postings (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    source TEXT, company TEXT, rank INTEGER, title TEXT, url TEXT, location TEXT, posted TEXT,
    approx_date INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS postings_run ON postings(run_id);
  CREATE INDEX IF NOT EXISTS postings_key ON postings(key);
  CREATE TABLE IF NOT EXISTS marks (
    key TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('applied', 'hidden')),
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS state (k TEXT PRIMARY KEY, v TEXT);
`);
// origin: 'server' = checked by the server, 'mac' = checked on the Mac (./jobsnow run)
// mirrored: 1 = downloaded from the online app into the Mac's database (replaced on every ./jobsnow open)
const runCols = db.prepare("PRAGMA table_info(runs)").all().map((c) => c.name);
if (!runCols.includes("origin")) db.exec("ALTER TABLE runs ADD COLUMN origin TEXT NOT NULL DEFAULT 'server'");
if (!runCols.includes("mirrored")) db.exec("ALTER TABLE runs ADD COLUMN mirrored INTEGER NOT NULL DEFAULT 0");

function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// ------------------------------------------------------------------ state
export function getState(k) {
  return db.prepare("SELECT v FROM state WHERE k = ?").get(k)?.v ?? null;
}

export function setState(k, v) {
  db.prepare("INSERT INTO state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v);
}

// Cross-process scan lock (the web server and the CLI can both start scans). Stale after 30 min.
export function acquireScanLock() {
  const now = new Date();
  const stale = new Date(now - 30 * 60e3).toISOString();
  db.prepare("INSERT OR IGNORE INTO state (k, v) VALUES ('scan_lock', '')").run();
  const r = db.prepare("UPDATE state SET v = ? WHERE k = 'scan_lock' AND (v = '' OR v < ?)").run(now.toISOString(), stale);
  return r.changes === 1;
}

export function releaseScanLock() {
  setState("scan_lock", "");
}

// ------------------------------------------------------------------ runs and postings
/** Keys of postings alerted in the last `days` days, so a posting is never reported twice. */
export function seenKeys(days = 45) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  return db.prepare("SELECT DISTINCT p.key FROM postings p JOIN runs r ON r.id = p.run_id WHERE r.run_at >= ?")
    .all(since).map((r) => r.key);
}

function insertRunRows(run, mirrored = false) {
  const { lastInsertRowid: runId } = db
    .prepare("INSERT INTO runs (run_at, window_start, kind, health, origin, mirrored) VALUES (?, ?, ?, ?, ?, ?)")
    .run(run.run_at, run.window_start, run.kind || "scan", JSON.stringify(run.health || []), run.origin || "server",
      mirrored ? 1 : 0);
  const ins = db.prepare(`INSERT INTO postings (run_id, key, source, company, rank, title, url, location, posted, approx_date)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const p of run.postings || []) {
    ins.run(runId, String(p.key), p.source ?? null, p.company ?? null, p.rank ?? null, p.title ?? null, p.url ?? null,
      p.location ?? null, p.posted == null ? null : String(p.posted), p.approx_date ? 1 : 0);
  }
  return Number(runId);
}

export function insertRun(run) {
  return tx(() => insertRunRows(run));
}

/** Add Mac runs (agent's data/runs.json) that aren't here yet. Returns how many were added. */
export function importMacRuns(runs) {
  return tx(() => {
    const have = new Set(db.prepare("SELECT run_at FROM runs").all().map((r) => r.run_at));
    const fresh = runs.filter((r) => r.run_at && !have.has(r.run_at));
    for (const r of fresh) insertRunRows({ ...r, origin: "mac" });
    return fresh.length;
  });
}

/**
 * Mac only: replace the previous download from the online app with a new one. The Mac's own checks are kept;
 * online runs that are copies of them (same run_at, e.g. Mac history imported on the server) are skipped.
 * Marks are made on the online app, so they are replaced too. Returns how many online runs were added.
 */
export function replaceMirror(runs, marks) {
  return tx(() => {
    db.exec("DELETE FROM runs WHERE mirrored = 1; DELETE FROM marks;");
    const have = new Set(db.prepare("SELECT run_at FROM runs").all().map((r) => r.run_at));
    const fresh = runs.filter((r) => r.run_at && !have.has(r.run_at));
    for (const r of fresh) insertRunRows(r, true);
    for (const [key, status] of Object.entries(marks)) if (MARK_STATUSES.includes(status)) setMark(key, status);
    return fresh.length;
  });
}

export function pruneRuns(keep) {
  db.prepare("DELETE FROM runs WHERE id NOT IN (SELECT id FROM runs ORDER BY run_at DESC, id DESC LIMIT ?)").run(keep);
}

/** Newest runs first, each with its postings (same shape the old tracker page used). */
export function listRuns(limit = 200, { origin = null } = {}) {
  const runs = origin
    ? db.prepare("SELECT * FROM runs WHERE origin = ? AND mirrored = 0 ORDER BY run_at DESC, id DESC LIMIT ?").all(origin, limit)
    : db.prepare("SELECT * FROM runs ORDER BY run_at DESC, id DESC LIMIT ?").all(limit);
  if (!runs.length) return [];
  const byRun = new Map(runs.map((r) => [r.id, []]));
  const rows = db.prepare(`SELECT * FROM postings WHERE run_id IN (${runs.map(() => "?").join(",")}) ORDER BY id`)
    .all(...runs.map((r) => r.id));
  for (const p of rows) {
    byRun.get(p.run_id).push({
      key: p.key, source: p.source, company: p.company, rank: p.rank, title: p.title, url: p.url,
      location: p.location, posted: p.posted, approx_date: !!p.approx_date,
    });
  }
  return runs.map((r) => ({
    id: r.id, run_at: r.run_at, window_start: r.window_start, kind: r.kind, origin: r.origin,
    health: JSON.parse(r.health), postings: byRun.get(r.id),
  }));
}

export function countRuns() {
  return db.prepare("SELECT COUNT(*) AS n FROM runs").get().n;
}

// ------------------------------------------------------------------ marks
export const MARK_STATUSES = ["applied", "hidden"];

export function getMarks() {
  return Object.fromEntries(db.prepare("SELECT key, status FROM marks").all().map((r) => [r.key, r.status]));
}

export function setMark(key, status) {
  if (status === null) db.prepare("DELETE FROM marks WHERE key = ?").run(key);
  else db.prepare(`INSERT INTO marks (key, status, updated_at) VALUES (?, ?, ?)
                   ON CONFLICT(key) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`)
    .run(key, status, new Date().toISOString());
}

// ------------------------------------------------------------------ backups
/** Consistent copy of the database into $DATA_DIR/backups, keeping the newest `keep` files. */
export function backup(keep) {
  const dir = path.join(config.dataDir, "backups");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `jobsnow-${new Date().toISOString().slice(0, 10)}.db`);
  fs.rmSync(file, { force: true });
  db.prepare("VACUUM INTO ?").run(file);
  const old = fs.readdirSync(dir).filter((f) => /^jobsnow-.*\.db$/.test(f)).sort().slice(0, -keep);
  for (const f of old) fs.rmSync(path.join(dir, f));
  return file;
}
