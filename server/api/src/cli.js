// Server maintenance commands. On the server:  docker compose exec app node src/cli.js <command>
//   scan [--only "Nvidia,Amazon"]   scan now
//   test-email                      send a test email
//   status                          last scan and source health
//   backup                          copy the database to /data/backups
//   import-mac runs.json            one-time copy of the Mac's history (old data/runs.json)
// Mac-side commands (used by agent/jobsnow.py): sync, mac-state, record-run
import fs from "node:fs";
import { config } from "./config.js";
import * as db from "./db.js";
import { sendEmail, windowLabel } from "./email.js";
import { runScan } from "./scanner.js";

const [cmd, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.flatMap((v, i) => (v.startsWith("--") ? [[v.slice(2), rest[i + 1]]] : [])));
const only = opt.only ?? null;

const commands = {
  async scan() {
    const r = await runScan({ only });
    if (r) console.log(`${r.new} new posting(s), ${r.ok}/${r.total} sources answered`);
  },
  async "test-email"() {
    const saved = await sendEmail("jobsNow test email", "Email alerts are working.", "<p>Email alerts are working.</p>");
    console.log(saved ? `Test email saved to ${saved}` : `Test email sent to ${config.email.to}`);
  },
  async status() {
    const [last] = db.listRuns(1);
    console.log("Database:        ", db.DB_PATH);
    console.log("Last successful: ", db.getState("last_success_at") || "never");
    console.log("Runs recorded:   ", db.countRuns());
    console.log("Environment:     ", `${config.appEnv} (checks: ${config.scanMode}, email: ${config.email.transport})`);
    console.log("Email alerts:    ", config.email.enabled ? `on → ${config.email.transport === "file" ? "saved to outbox/" : config.email.to}` : "off");
    if (last) {
      console.log(`Last scan:        ${windowLabel(last.window_start, last.run_at)}, ${last.postings.length} new`);
      for (const h of last.health.filter((x) => !x.ok)) console.log(`  failed: ${h.source} — ${h.error}`);
    }
  },
  async backup() {
    console.log("Saved", db.backup(config.keepBackups));
  },
  // Mac: refresh the online part of the Mac's database (its own checks are kept).
  //   sync --url https://jobs.example.com --cache ../data/online.json
  // If the site can't be reached, the last downloaded copy (--cache) is used.
  async sync() {
    const base = (opt.url || "").replace(/\/+$/, "");
    if (!/^https?:\/\//.test(base)) throw new Error("Usage: node src/cli.js sync --url URL [--cache FILE]");
    let online, note;
    try {
      const res = await fetch(`${base}/api/tracker?limit=${config.keepRuns}`, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      online = await res.json();
      if (!Array.isArray(online.runs)) throw new Error("unexpected response");
      if (opt.cache) fs.writeFileSync(opt.cache, JSON.stringify(online));
      note = `from ${base}`;
    } catch (e) {
      if (!opt.cache || !fs.existsSync(opt.cache)) throw new Error(`Couldn't reach ${base} (${e.message}) and there is no saved copy`);
      online = JSON.parse(fs.readFileSync(opt.cache, "utf8"));
      note = `from the saved copy (couldn't reach ${base}: ${e.message})`;
    }
    const added = db.replaceMirror(online.runs, online.marks || {});
    const mac = db.listRuns(config.keepRuns, { origin: "mac" }).length;
    console.log(`Local app: ${added} online run(s) ${note}, ${mac} Mac run(s)`);
  },
  // Mac: what agent/jobsnow.py needs before a check.  mac-state [--runs N]
  async "mac-state"() {
    console.log(JSON.stringify({
      last_success_at: db.getState("mac_last_success_at"),
      last_attempt_at: db.getState("mac_last_attempt_at"),
      seen: db.seenKeys(),
      runs: db.listRuns(Number(opt.runs) || 0, { origin: "mac" }),
    }));
  },
  // Mac: store a check's result.  record-run FILE  with FILE = {"run": {...} | null, "success": bool, "attempt_at": iso | null}
  async "record-run"() {
    const rec = JSON.parse(fs.readFileSync(rest[0], "utf8"));
    if (rec.run) {
      db.insertRun({ ...rec.run, origin: "mac" });
      db.pruneRuns(config.keepRuns);
    }
    if (rec.attempt_at) db.setState("mac_last_attempt_at", rec.attempt_at);
    if (rec.success && rec.run) db.setState("mac_last_success_at", rec.run.run_at);
  },
  // Copy Mac history (the old data/runs.json) into this database.  import-mac runs.json [--state state.json]
  // On the server it adds the Mac's history to the online app; on the Mac it moves the old JSON files into the database.
  async "import-mac"() {
    if (!rest[0] || rest[0].startsWith("--")) throw new Error("Usage: node src/cli.js import-mac runs.json [--state state.json]");
    const added = db.importMacRuns(JSON.parse(fs.readFileSync(rest[0], "utf8")));
    db.pruneRuns(config.keepRuns);
    if (opt.state) {
      const st = JSON.parse(fs.readFileSync(opt.state, "utf8"));
      for (const k of ["last_success_at", "last_attempt_at"]) {
        if (st[k] && !db.getState(`mac_${k}`)) db.setState(`mac_${k}`, st[k]);
      }
    }
    console.log(`Imported ${added} Mac run(s); runs already present were skipped.`);
  },
};

if (!commands[cmd]) {
  console.error("Usage: node src/cli.js scan [--only \"A,B\"] | test-email | status | backup | import-mac FILE [--state FILE] | sync --url URL [--cache FILE] | mac-state [--runs N] | record-run FILE");
  process.exit(1);
}
try {
  await commands[cmd]();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
