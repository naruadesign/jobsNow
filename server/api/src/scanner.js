// Runs the shared Python scanner (agent/scan.py) and stores the result. Mirrors cmd_run in agent/jobsnow.py.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "./config.js";
import * as db from "./db.js";
import { sendRunAlert } from "./email.js";

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`);

async function scanOnce(startDate, only) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jobsnow-"));
  try {
    const seenFile = path.join(tmp, "seen.json");
    const outFile = path.join(tmp, "results.json");
    fs.writeFileSync(seenFile, JSON.stringify(db.seenKeys()));
    const hours = (Date.now() - startDate.getTime()) / 36e5;
    const args = [path.join(config.scannerDir, "scan.py"), "--companies", path.join(config.scannerDir, "companies.json"),
      "--seen", seenFile, "--out", outFile, "--hours", hours.toFixed(3)];
    if (only) args.push("--only", only);
    // SCAN_MODE=replay: scan.py answers every request from recorded responses (offline, see devenv/fixtures)
    const env = config.scanMode === "replay"
      ? { ...process.env, JOBSNOW_HTTP_MODE: "replay", JOBSNOW_FIXTURES: config.fixturesDir }
      : process.env;
    await run(config.python, args, { timeout: 20 * 60e3, maxBuffer: 10 * 1024 * 1024, env });
    return JSON.parse(fs.readFileSync(outFile, "utf8"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Scan, store the run, email. `only` = comma list of sources (testing; does not move the window). */
export async function runScan({ only = null, retryDelayMs = 120_000 } = {}) {
  if (!db.acquireScanLock()) {
    log("skip: another scan is in progress");
    return null;
  }
  try {
    // catch-up window: since the last successful scan (at least 24 h, at most MAX_CATCHUP_DAYS)
    const now = Date.now();
    let start = now - 24 * 36e5;
    const last = db.getState("last_success_at");
    if (last) start = Math.max(Math.min(Date.parse(last), start), now - config.maxCatchupDays * 864e5);
    log(`scan: window from ${new Date(start).toISOString()} (${Math.round((now - start) / 36e5)} h)`);

    const t0 = Date.now();
    let res = await scanOnce(new Date(start), only);
    let ok = res.health.filter((h) => h.ok).length;
    if (!ok && config.scanMode === "live") { // everything failed — usually a network blip; retry once
      log("every source failed; retrying in 2 minutes");
      await sleep(retryDelayMs);
      res = await scanOnce(new Date(start), only);
      ok = res.health.filter((h) => h.ok).length;
    }
    log(`done in ${Math.round((Date.now() - t0) / 1000)}s: ${res.new.length} new, ${ok}/${res.health.length} sources answered`);
    for (const h of res.health) if (!h.ok) log(`  source failed: ${h.source} — ${h.error}`);

    const runRec = { run_at: res.run_at, window_start: res.window_start, kind: "scan", health: res.health, postings: res.new };
    db.insertRun(runRec);
    db.pruneRuns(config.keepRuns);
    if (ok && !only) db.setState("last_success_at", res.run_at); // only a real, at-least-partly-successful run moves the window
    db.setState("last_attempt_at", res.run_at);

    try {
      log("backup: " + db.backup(config.keepBackups));
    } catch (e) {
      log(`backup failed: ${e.message}`);
    }
    if (config.email.enabled) {
      try {
        const saved = await sendRunAlert(runRec);
        log(saved ? `email saved: ${saved}` : "email sent");
      } catch (e) {
        log(`email failed: ${e.message}`);
      }
    }
    return { new: res.new.length, ok, total: res.health.length };
  } finally {
    db.releaseScanLock();
  }
}
