// HTTP API + the built React app. Reading is public; changing marks needs the admin cookie.
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { isAdmin, login, loginEnabled, logout, requireAdmin } from "./auth.js";
import { config } from "./config.js";
import * as db from "./db.js";

const MAX_KEY = 500;

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind Caddy: use its X-Forwarded-For for the client IP
  app.use((_req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' data:; style-src 'self'; font-src 'self'; connect-src 'self'; " +
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    next();
  });
  app.use(express.json({ limit: "2mb" }));

  const api = express.Router();
  api.get("/health", (_req, res) => {
    res.json({ ok: true, lastSuccessAt: db.getState("last_success_at"), runs: db.countRuns() });
  });

  // ?limit= lets the Mac's local app (./jobsnow open) fetch the full history; the website uses the default.
  api.get("/tracker", (req, res) => {
    res.set("Cache-Control", "no-store");
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), config.keepRuns);
    res.json({
      generated_at: new Date().toISOString(),
      env: config.appEnv,
      scan_hours: config.scanHours,
      runs: db.listRuns(limit),
      marks: db.getMarks(),
    });
  });

  api.get("/session", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ admin: isAdmin(req), loginEnabled: loginEnabled() });
  });
  api.post("/login", login);
  api.post("/logout", logout);

  api.put("/marks/:key", requireAdmin, (req, res) => {
    const key = req.params.key;
    const status = req.body?.status ?? null;
    if (!key || key.length > MAX_KEY) return res.status(400).json({ error: "Bad posting key." });
    if (status !== null && !db.MARK_STATUSES.includes(status)) return res.status(400).json({ error: "Bad status." });
    db.setMark(key, status);
    res.json({ key, status });
  });

  api.use((_req, res) => res.status(404).json({ error: "Not found." }));
  app.use("/api", api);

  // React app (built by Vite). Hashed assets cache for a year; index.html never caches.
  if (fs.existsSync(config.webDist)) {
    app.use("/assets", express.static(path.join(config.webDist, "assets"), { immutable: true, maxAge: "1y" }));
    app.use(express.static(config.webDist, { index: false, maxAge: "1h" }));
    app.get("/{*any}", (_req, res) => {
      res.set("Cache-Control", "no-cache");
      res.sendFile(path.join(config.webDist, "index.html"));
    });
  }

  app.use((err, _req, res, _next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON." });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "File too large." });
    console.error(err);
    res.status(500).json({ error: "Server error." });
  });
  return app;
}
