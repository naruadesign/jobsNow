// Scans at SCAN_HOURS (default 7 AM, 1 PM and 7 PM US Central). After downtime, catches up on start.
import { config } from "./config.js";
import * as db from "./db.js";
import { log, runScan } from "./scanner.js";

const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: config.timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function centralNow() {
  const p = Object.fromEntries(parts.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

async function safeScan(reason) {
  log(`scheduled scan (${reason})`);
  try {
    await runScan();
  } catch (e) {
    log(`scan error: ${e.stack || e.message}`);
  }
}

function tick() {
  const t = centralNow();
  if (!config.scanHours.includes(t.hour) || t.minute >= 15) return;
  const slot = `${t.date} ${t.hour}`;
  if (db.getState("last_slot") === slot) return;
  db.setState("last_slot", slot);
  safeScan(`${t.hour}:00 CT`);
}

export function startScheduler() {
  log(`scheduler: scans at ${config.scanHours.map((h) => `${h}:00`).join(", ")} ${config.timeZone}`);
  setInterval(tick, 30_000).unref();
  // Server was down at a scheduled time (or this is the first start)? Scan once it is up.
  const last = db.getState("last_success_at");
  if (!last || Date.now() - Date.parse(last) > 13 * 36e5) setTimeout(() => safeScan("catch-up"), 20_000).unref();
}
