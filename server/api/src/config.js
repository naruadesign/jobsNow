// All settings come from environment variables (the .env file on the server). See server/.env.example.
// APP_ENV picks safe defaults per environment:
//   production  : real checks, Gmail alerts, scheduler on (the default when APP_ENV is not set)
//   staging     : no checks, alerts saved to files
//   development : recorded checks (offline), alerts saved to files, scheduler off (run via ./dev)
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const bool = (v, dflt) => (v === undefined || v === "" ? dflt : /^(1|true|yes|on)$/i.test(v));
const num = (v, dflt) => (v === undefined || v === "" || isNaN(Number(v)) ? dflt : Number(v));

const appEnv = env.APP_ENV || "production";
if (!["production", "staging", "development"].includes(appEnv)) throw new Error(`APP_ENV must be production, staging or development (got "${appEnv}")`);
const prod = appEnv === "production";

export const config = {
  appEnv,
  port: num(env.PORT, 3000),
  dataDir: env.DATA_DIR || path.resolve(here, "../../data"),
  webDist: env.WEB_DIST || path.resolve(here, "../../web/dist"),
  // scan.py and companies.json: shared with the Mac tool (jobsNow/agent) so one fix covers both
  scannerDir: env.SCANNER_DIR || path.resolve(here, "../../../agent"),
  python: env.PYTHON || "python3",
  // live = fetch the job sites; replay = answer from recorded responses in FIXTURES_DIR (offline)
  scanMode: env.SCAN_MODE || (appEnv === "development" ? "replay" : "live"),
  fixturesDir: env.FIXTURES_DIR || path.resolve(here, "../../../devenv/fixtures"),

  adminPassword: env.ADMIN_PASSWORD || "",
  sessionSecret: env.SESSION_SECRET || "",
  cookieSecure: bool(env.COOKIE_SECURE, true),

  scheduler: bool(env.SCHEDULER, prod),
  timeZone: "America/Chicago",
  scanHours: (env.SCAN_HOURS || "7,13,19").split(",").map((h) => Number(h.trim())).filter((h) => h >= 0 && h < 24),
  maxCatchupDays: num(env.MAX_CATCHUP_DAYS, 7),
  keepRuns: num(env.KEEP_RUNS, 400),
  keepBackups: num(env.KEEP_BACKUPS, 14),

  email: {
    enabled: bool(env.EMAIL_ENABLED, false),
    // gmail = send through Gmail; file = save each alert as .eml + .html in $DATA_DIR/outbox
    transport: env.EMAIL_TRANSPORT || (prod ? "gmail" : "file"),
    user: env.GMAIL_USER || "",
    appPassword: (env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, ""),
    to: env.EMAIL_TO || env.GMAIL_USER || "",
  },
  siteUrl: env.SITE_URL || (env.DOMAIN ? `https://${env.DOMAIN}` : ""),
};

// Guard: production must never run on recorded data or swallow its alerts.
if (prod && config.scanMode !== "live") throw new Error("APP_ENV=production requires SCAN_MODE=live");
if (prod && config.email.enabled && config.email.transport !== "gmail") throw new Error("APP_ENV=production requires EMAIL_TRANSPORT=gmail");
if (!prod && config.email.transport === "gmail" && config.email.enabled) {
  console.warn(`APP_ENV=${appEnv} is set to send real email through Gmail.`);
}
if (!["live", "replay"].includes(config.scanMode)) throw new Error("SCAN_MODE must be live or replay");
if (!["gmail", "file"].includes(config.email.transport)) throw new Error("EMAIL_TRANSPORT must be gmail or file");
