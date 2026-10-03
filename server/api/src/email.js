// Gmail alerts, same content as the Mac tool's emails (agent/jobsnow.py → alert()).
import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { config } from "./config.js";

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: config.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
export const windowLabel = (startIso, endIso) => `${fmt.format(new Date(startIso))} – ${fmt.format(new Date(endIso))} CT`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** EMAIL_TRANSPORT=file: save the alert in $DATA_DIR/outbox instead of sending it. Returns the .eml path. */
async function saveEmail(subject, text, html) {
  const dir = path.join(config.dataDir, "outbox");
  fs.mkdirSync(dir, { recursive: true });
  const t = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  const info = await t.sendMail({ from: config.email.user || "jobsnow@localhost", to: config.email.to || "you@localhost", subject, text, html });
  const base = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${subject.replace(/[^\w-]+/g, "_").slice(0, 60)}`);
  fs.writeFileSync(`${base}.eml`, info.message);
  fs.writeFileSync(`${base}.html`, html);
  return `${base}.eml`;
}

export async function sendEmail(subject, text, html) {
  const e = config.email;
  if (e.transport === "file") return saveEmail(subject, text, html);
  if (!e.user || !e.appPassword) throw new Error("Set GMAIL_USER and GMAIL_APP_PASSWORD in .env");
  if (!/^[a-z]{16}$/i.test(e.appPassword)) {
    throw new Error("GMAIL_APP_PASSWORD must be a 16-letter Gmail app password, not your normal Google password");
  }
  // 587 + STARTTLS: many networks and hosts drop Gmail's port 465 at login
  const t = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 587, secure: false, requireTLS: true,
    auth: { user: e.user, pass: e.appPassword }, connectionTimeout: 30_000,
  });
  await t.sendMail({ from: e.user, to: e.to, subject, text, html });
}

export async function sendRunAlert(run) {
  const n = run.postings.length;
  const label = windowLabel(run.window_start, run.run_at);
  const failed = run.health.filter((h) => !h.ok).map((h) => h.source);
  const head = n ? `jobsNow: ${n} new posting(s), ${label}` : `No new posting — ${label}`;
  const lines = [head, ""];
  const rows = [];
  for (const p of run.postings) {
    const rk = p.rank ? ` (F500 #${p.rank})` : "";
    const ap = p.approx_date ? ", date approx." : "";
    lines.push(`${p.title} — ${p.company}${rk} · ${p.location} · ${p.posted}${ap}\n  ${p.url}`);
    rows.push(`<li style="margin:0 0 10px"><a href="${esc(p.url)}"><b>${esc(p.title)}</b></a><br>` +
      `${esc(p.company)}${esc(rk)} · ${esc(p.location)} · ${esc(p.posted)}${ap}</li>`);
  }
  if (failed.length) lines.push("", "Sources not reachable this run: " + failed.join(", "));
  if (config.siteUrl) lines.push("", "Tracker: " + config.siteUrl);
  const html = `<p><b>${esc(head)}</b></p><ul style="padding-left:18px">${rows.join("")}</ul>` +
    (failed.length ? `<p style="color:#666">Sources not reachable this run: ${esc(failed.join(", "))}</p>` : "") +
    (config.siteUrl ? `<p><a href="${esc(config.siteUrl)}">Open the tracker</a></p>` : "");
  const subject = n ? `jobsNow: ${n} new posting${n !== 1 ? "s" : ""} (${label})` : `jobsNow: No new posting (${label})`;
  return sendEmail(subject, lines.join("\n"), html);
}
