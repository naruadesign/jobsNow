// All settings come from environment variables (the .env file on the server). See server/.env.example.
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const bool = (v, dflt) => (v === undefined || v === "" ? dflt : /^(1|true|yes|on)$/i.test(v));
const num = (v, dflt) => (v === undefined || v === "" || isNaN(Number(v)) ? dflt : Number(v));

export const config = {
  port: num(env.PORT, 3000),
  dataDir: env.DATA_DIR || path.resolve(here, "../../data"),
  webDist: env.WEB_DIST || path.resolve(here, "../../web/dist"),
  // scan.py and companies.json: shared with the Mac tool (jobsNow/agent) so one fix covers both
  scannerDir: env.SCANNER_DIR || path.resolve(here, "../../../agent"),
  python: env.PYTHON || "python3",

  adminPassword: env.ADMIN_PASSWORD || "",
  sessionSecret: env.SESSION_SECRET || "",
  cookieSecure: bool(env.COOKIE_SECURE, true),

  scheduler: bool(env.SCHEDULER, true),
  timeZone: "America/Chicago",
  scanHours: (env.SCAN_HOURS || "7,13,19").split(",").map((h) => Number(h.trim())).filter((h) => h >= 0 && h < 24),
  maxCatchupDays: num(env.MAX_CATCHUP_DAYS, 7),
  keepRuns: num(env.KEEP_RUNS, 400),
  keepBackups: num(env.KEEP_BACKUPS, 14),

  email: {
    enabled: bool(env.EMAIL_ENABLED, false),
    user: env.GMAIL_USER || "",
    appPassword: (env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, ""),
    to: env.EMAIL_TO || env.GMAIL_USER || "",
  },
  siteUrl: env.SITE_URL || (env.DOMAIN ? `https://${env.DOMAIN}` : ""),
};
