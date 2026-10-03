// One admin password (ADMIN_PASSWORD). Signing in sets a signed, HttpOnly cookie for 30 days.
import crypto from "node:crypto";
import { config } from "./config.js";

const COOKIE = "jn_admin";
const MAX_AGE_S = 30 * 24 * 3600;
const secret = config.sessionSecret || crypto.randomBytes(32).toString("hex");
if (!config.sessionSecret) console.warn("SESSION_SECRET is not set: admin sign-ins will reset whenever the server restarts.");
if (!config.adminPassword) console.warn("ADMIN_PASSWORD is not set: admin sign-in is disabled.");

const sha = (s) => crypto.createHash("sha256").update(s).digest();
const sign = (v) => crypto.createHmac("sha256", secret).update(v).digest("base64url");
export const loginEnabled = () => !!config.adminPassword;

function readCookie(req, name) {
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function isAdmin(req) {
  const c = readCookie(req, COOKIE);
  if (!c || !loginEnabled()) return false;
  const [exp, mac] = c.split(".");
  if (!exp || !mac || Number(exp) < Date.now() / 1000) return false;
  const want = Buffer.from(sign(exp));
  const got = Buffer.from(mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  res.status(401).json({ error: "Sign in as admin first." });
}

// Brute-force guard: 10 failed attempts per IP per 15 minutes.
const failures = new Map();
const WINDOW_MS = 15 * 60e3;

export function login(req, res) {
  if (!loginEnabled()) return res.status(503).json({ error: "Admin sign-in is off: ADMIN_PASSWORD is not set on the server." });
  const ip = req.ip || "?";
  const f = failures.get(ip);
  if (f && f.until > Date.now() && f.count >= 10) {
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  }
  const pw = typeof req.body?.password === "string" ? req.body.password : "";
  if (!crypto.timingSafeEqual(sha(pw), sha(config.adminPassword))) {
    const cur = f && f.until > Date.now() ? f : { count: 0, until: Date.now() + WINDOW_MS };
    cur.count += 1;
    failures.set(ip, cur);
    return res.status(401).json({ error: "Wrong password." });
  }
  failures.delete(ip);
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE_S);
  res.cookie(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true, secure: config.cookieSecure, sameSite: "strict", maxAge: MAX_AGE_S * 1000, path: "/",
  });
  res.json({ admin: true });
}

export function logout(_req, res) {
  res.clearCookie(COOKIE, { httpOnly: true, secure: config.cookieSecure, sameSite: "strict", path: "/" });
  res.json({ admin: false });
}
