#!/usr/bin/env node
// Checks that server/web/README.md still matches the React app's code.
// Usage (from anywhere):  node .claude/skills/react-app-docs/check.mjs [--quiet]
// Exit 0 = in sync, 1 = README needs updating (each problem is listed).
// Part of the react-app-docs skill: extend the checks below when the app gains something new to document.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(here, "../../../server/web");
const README = path.join(WEB, "README.md");
const quiet = process.argv.includes("--quiet");
const problems = [];
const miss = (what, hint) => problems.push(`${what}${hint ? ` (${hint})` : ""}`);

if (!fs.existsSync(README)) {
  console.error("server/web/README.md is missing.");
  process.exit(1);
}
const readme = fs.readFileSync(README, "utf8");
const has = (s) => readme.toLowerCase().includes(String(s).toLowerCase());
// whole-name match for file names, so "Bar.tsx" isn't found inside "AdminBar.tsx"
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasName = (n, text = readme) => new RegExp(`(?<![\\w-])${esc(n)}(?![\\w-])`).test(text);
const read = (rel) => fs.readFileSync(path.join(WEB, rel), "utf8");
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });

// 1. Every source file is described (Project structure / Features).
const srcFiles = walk(path.join(WEB, "src")).map((p) => path.relative(WEB, p));
for (const f of srcFiles) if (!hasName(path.basename(f))) miss(`src file not in README: ${f}`, "add it to Project structure");
for (const f of ["index.html", "vite.config.ts", "tsconfig.json", "package.json"]) {
  if (fs.existsSync(path.join(WEB, f)) && !hasName(f)) miss(`config file not in README: ${f}`);
}
for (const f of fs.existsSync(path.join(WEB, "public")) ? fs.readdirSync(path.join(WEB, "public")) : []) {
  if (!hasName(f)) miss(`public file not in README: public/${f}`);
}

// 2. README doesn't mention source files that no longer exist.
const names = new Set(srcFiles.map((f) => path.basename(f)));
for (const m of readme.matchAll(/(?<![\w.\/-])([A-Za-z][\w-]*\.(?:tsx|ts|css))\b/g)) {
  const n = m[1];
  if (["vite.config.ts"].includes(n) || n.endsWith(".d.ts")) continue;
  if (!names.has(n)) miss(`README mentions a file that doesn't exist in src/: ${n}`, "remove or rename it");
}

// 3. npm scripts.
const pkg = JSON.parse(read("package.json"));
for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
  if (!has(`npm run ${name}`)) miss(`npm script not documented: npm run ${name} → ${cmd}`, "add it to Scripts");
}
for (const m of readme.matchAll(/npm run ([\w:-]+)/g)) {
  // scripts of the API package may be documented here too
  const apiPkg = JSON.parse(fs.readFileSync(path.resolve(WEB, "../api/package.json"), "utf8"));
  if (!(m[1] in (pkg.scripts || {})) && !(m[1] in (apiPkg.scripts || {}))) miss(`README mentions a script that doesn't exist: npm run ${m[1]}`);
}

// 3b. Every ./dev command (case labels in the jobsNow/dev script) is documented.
const devScript = path.resolve(WEB, "../../dev");
if (fs.existsSync(devScript)) {
  const body = fs.readFileSync(devScript, "utf8");
  for (const m of body.matchAll(/^\s{2}([a-z][\w-]*(?:\|[a-z][\w-]*)*)\)/gm)) {
    for (const c of m[1].split("|")) if (c !== "help" && !has(`./dev ${c}`)) miss(`./dev command not documented: ./dev ${c}`, "add it to Developer commands");
  }
}

// 4. Dependencies (by full name, short name, or short name with spaces: "bricolage-grotesque" → "Bricolage Grotesque").
for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
  if (dep.startsWith("@types/")) continue;
  const short = dep.split("/").pop();
  if (![dep, short, short.replace(/-/g, " ")].some(has)) miss(`dependency not mentioned: ${dep}`, "mention it in Stack or Features");
}

// 5. API client: every method, path and exported type.
const api = read("src/api.ts");
const block = api.slice(api.indexOf("export const api"));
for (const m of block.matchAll(/^\s{2}(\w+):/gm)) if (!has(`api.${m[1]}(`)) miss(`API method not in the API calls table: api.${m[1]}()`);
for (const m of api.matchAll(/call<[^>]*>\(\s*[`"](\/[\w/-]+)/g)) {
  const p = m[1].replace(/\/$/, "");
  if (!has(`/api${p}`)) miss(`API path not documented: /api${p}`);
}
for (const m of api.matchAll(/export (?:interface|type|class) (\w+)/g)) {
  if (m[1] !== "ApiError" && !has(m[1])) miss(`exported type not mentioned: ${m[1]}`);
}

// 6. Browser storage keys, ports and timers used in code.
const code = srcFiles.filter((f) => /\.(tsx?|css)$/.test(f)).map(read).join("\n");
for (const m of code.matchAll(/localStorage\.(?:get|set)Item\("([^"]+)"/g)) {
  if (!has(m[1])) miss(`localStorage key not documented: ${m[1]}`);
}
// Keys kept in constants (const KEY = "jn-theme") are found by the app's "jn-" prefix.
for (const m of new Set([...code.matchAll(/["'`](jn-[a-z0-9-]+)["'`]/g)].map((x) => x[1]))) {
  if (!has(m)) miss(`browser storage key not documented: ${m}`);
}
for (const m of read("vite.config.ts").matchAll(/localhost:(\d+)/g)) if (!has(`localhost:${m[1]}`)) miss(`dev proxy port not documented: ${m[1]}`);
const refresh = code.match(/REFRESH_MS\s*=\s*([\d.]+)\s*\*\s*60e3/);
if (refresh && !has(`every ${refresh[1]} minute`)) miss(`auto-refresh interval changed: code refreshes every ${refresh[1]} minutes`);

// 7. Components each have a Features row (the table's "Where" column).
for (const f of srcFiles.filter((f) => f.startsWith("src/components/"))) {
  const n = path.basename(f);
  const inFeatures = hasName(n, readme.split("## How it fits together")[0]);
  if (!inFeatures) miss(`component has no Features row: ${n}`, "add what it does to the Features table");
}

if (problems.length) {
  console.error(`server/web/README.md is out of date (${problems.length}):`);
  for (const p of problems) console.error("  - " + p);
  console.error("Update it with the react-app-docs skill (.claude/skills/react-app-docs/SKILL.md).");
  process.exit(1);
}
if (!quiet) console.log(`server/web/README.md matches the code (${srcFiles.length} src files, ${Object.keys(pkg.scripts || {}).length} scripts checked).`);
