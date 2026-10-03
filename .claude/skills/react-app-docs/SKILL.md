---
name: react-app-docs
description: Keeps server/web/README.md (the jobsNow React app's features, structure, API calls, developer and deploy commands) in sync with the code. Use after ANY change under server/web/ or to the ./dev script (components, styles, api.ts, format.ts, package.json scripts or dependencies, vite/tsconfig, index.html, public/), after changing the API endpoints, data shape or deploy flow the app depends on (server/api/src/app.js, db.js, server/Dockerfile, server/deploy.sh, ./jobsnow open), when a hook reports "server/web/README.md is out of date", or when asked to document or check the React app's docs.
---

# React app docs (server/web/README.md)

Goal: `server/web/README.md` always describes the React app exactly as the code is. Update it **in the same
change** as the code, then verify with the check script. Paths below are relative to the jobsNow folder.

## Steps

1. **Run the check** to see structural drift:
   ```bash
   node .claude/skills/react-app-docs/check.mjs
   ```
   It verifies: every `src/` file, config and `public/` file is listed; no stale file names; every npm script,
   dependency, `api.*` method, `/api/...` path, exported type, `localStorage` key, dev proxy port and the
   auto-refresh interval is documented; every component has a Features row.

2. **Review behavior changes the script can't see.** Look at what changed (the edits you just made, or
   `git diff`/file timestamps if unsure) and update the matching README section:

   | What changed | README section to update |
   |---|---|
   | New/changed UI behavior, component, filter, view, label, empty state | Features table (feature, file, notes) |
   | New/renamed/removed file or folder | Project structure tree |
   | `api.ts` calls, API types, server endpoints in `server/api/src/app.js` | API calls table, How it fits together |
   | `package.json` scripts or dependencies | Scripts table, Stack line, Developer commands |
   | `vite.config.ts`, ports, proxy, `tsconfig.json` | Project structure, Scripts, Developer commands |
   | Styles, tokens, themes, breakpoints in `index.css` | Features (theme/phone rows), Conventions |
   | Fonts, CSP, external assets | Features (Self-hosted fonts), How it fits together |
   | Deploy flow: `server/Dockerfile`, `server/deploy.sh`, `server/ops/`, `.github/workflows/`, `./jobsnow open` build logic | Deploy (and `server/README.md`) |
   | `./dev` script commands, `devenv/`, Node version, setup steps | Developer commands |

   Keep the README's style: short sentences, tables for reference, commands in code blocks, user-facing wording
   in the Features table. Don't describe things that aren't in the code.

3. **Re-run the check** until it prints `matches the code`. Also confirm the app still builds when code changed:
   `cd server/web && npm run build` (then `rm -f tsconfig.tsbuildinfo`).

4. **Related docs:** if the change affects how the app is run or deployed for the user (not just developers),
   also update `server/README.md` (server operations) or the main `README.md` (`./jobsnow` commands).

## Self-update

This skill must keep up with the app. In the same change, update the skill itself when:

- The app gains something the check can't verify (e.g. a router and routes, env variables like `import.meta.env.*`,
  a test runner, new top-level folders, new storage keys pattern): add a check for it in `check.mjs`, and a row
  to the table in step 2.
- The README gains, renames or removes a section: update the table in step 2 and any section names `check.mjs`
  relies on (it splits on the `## How it fits together` heading to find the Features part).
- A check gives false positives: fix the rule in `check.mjs` rather than bending the README.
- The `description` above no longer lists the paths that affect the app: update it so the skill triggers.

After editing `check.mjs`, run it once against the current README (expect a pass) and once against a
deliberately broken case (expect the new problem to be reported), then restore.

Record each self-update in the log below (date, what changed, why).

## Automatic trigger

A project hook (`.claude/settings.json`, PostToolUse on Edit/Write/MultiEdit) runs
`.claude/skills/react-app-docs/hook.sh` whenever a file under `server/web/` changes. It runs the check and, if the
README is out of date, reports the problems so this skill gets applied; otherwise it reminds you to review
behavior changes (step 2).

## Self-update log

- 2026-10-02: Skill created with check.mjs (files, scripts, dependencies, API methods/paths/types, storage keys,
  proxy port, refresh interval, component Features rows) and the PostToolUse hook.
- 2026-10-02: Development moved to the `./dev` script (offline devenv/, recordings, file email); `.env.dev` removed.
  check.mjs now verifies every `./dev` command is in Developer commands; step 2 table updated.
- 2026-10-03: Deploys moved to GitHub Actions (staging on push, production on release) through server/ops;
  step 2 table now lists those files for the Deploy section.
- 2026-10-03: The check missed the theme toggle's storage key because it lives in a constant
  (`const KEY = "jn-theme"`). check.mjs now also requires every `"jn-…"` string in src to be documented.
