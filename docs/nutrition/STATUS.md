# Nutrition extension: development status

Branch: `feature/nutrition-platform`, started from `upstream/main` (e4a68a94c). Pushed to the
fork; not merged into `main` and not deployed.

## Done and committed

- Server side (`api/nutrition/`): one SQLite file per profile (`node:sqlite`), migrations 1 and
  2, the RPC route, AI adapter with spending gates, barcode lookup, export and backup.
- Frontend: every Food screen (Today, quick add, foods, barcode, label photos, assistant,
  settings, recipes, pantry, meal plan, shopping, suggestions, insights).
- Opt-in switch: `NUTRITION=on` (set by `docker-compose.nutrition.yml`); off, the server answers
  `/api/config` exactly as upstream does.
- Weekly upstream-sync workflow and `scripts/upstream-sync.sh`; Pi deployment in
  [PI_DEPLOY.md](PI_DEPLOY.md).

## Verification (at 4903d1513; later commits change docs only)

- Nutrition tests: api 125 of 125, frontend 163 of 163.
- Clean LF checkout, full suites: api 1198 of 1209, frontend 10255 of 10266. Every failure also
  fails on unmodified upstream on this Windows machine (Windows paths, file modes, sockets,
  missing native build output). `History.grow` and `useStore.tabs-owner` time out only under
  full-suite load and pass alone. `dockerfile-copy` and `color-mix-fallback` (which covers the
  nutrition CSS) pass once their Windows path separators are normalised.
- Generated-file checks, locales, source strings (strict) and `vite build` pass.
- Live run against a real api and dev server with a mock AI: foods, diary, a recipe, pantry, a
  prepared batch with its stock events, an AI-assisted log, a week plan and a shopping list.
- Not run here: Docker builds and ARM64 runtime (Docker Desktop on the dev machine does not
  start). Run PI_DEPLOY.md step 5 on the Pi.

## Review findings

No material defects. Checked: session gate on every route, central CSRF check, per-profile file
with a strict id in the path, migrations transactional and refusing a newer file, workout data
untouched (nutrition never writes `state-<uid>.json`), AI output validated against schemas and
re-resolved to the profile's own ids before anything is saved, API key kept on the server,
photos size-capped, magic-byte checked and served sandboxed, barcode digits only to a fixed host
with a timeout, prepared batches never deducting raw ingredients twice.

Known limits: four label photos at the 1.5 MB maximum exceed the 5 MB request cap (the app
shrinks photos first); the upstream-sync workflow tests nutrition only once it is on `main`.
