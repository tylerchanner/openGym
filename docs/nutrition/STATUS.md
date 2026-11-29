# Nutrition extension: development status

Branch: `feature/nutrition-platform`, started from `upstream/main` (e4a68a94c). Nothing is merged,
pushed or deployed.

## Done and committed

- Architecture, data model, API contract, privacy, deployment and upstream docs (this folder).
- `api/nutrition/core/`: all nutrition arithmetic, shared by server and app. 27 tests pass.
- Frontend: every Food screen (Today, quick add, foods, barcode, label photos, assistant,
  settings, recipes, pantry, meal plan, shopping, suggestions, insights). 133 tests pass with the
  server mocked. `vite build`, `check-source-strings --strict` and `check-locales` pass.
- Weekly upstream-sync workflow (read-only check job, separate publish job) and
  `scripts/upstream-sync.sh`. Not yet run end to end.
- `docker-compose.nutrition.yml` so the Pi uses this fork's own images.

## In progress, NOT committed

The server side (`api/nutrition/db.js`, migrations, ops, routes, AI adapter, barcode lookup,
export/backup, `core/recommend.js`, tests, and edits to `api/server.js`, `api/Dockerfile`,
`web/Dockerfile`, `api/openapi.yaml`, `.env.example`). The backend agent was stopped part way
when the usage limit was reached. Its files are in the working tree as it left them and have not
been reviewed or tested. **Without them the Food tab does not appear**, because it waits for the
server to report `nutrition.on`.

## Outstanding

1. Finish, review and test the server side; reconcile the frontend's API guesses (listed in the
   two frontend agents' reports: suggest filter names, `stock.proposed` shape, `recipes.prepare`
   result, `analytics.days` shape, shopping item counts).
2. Stock "ask" confirmation after logging a recipe or a prepared portion; recipe photo deletion;
   renaming shopping lists.
3. Browser check at phone and desktop widths, both themes, against the real server.
4. Independent review of persistence, stock deductions, AI validation and security.
5. Final report.

## Test baseline (this Windows checkout)

`core.autocrlf=true` makes some upstream tests fail before any change. In a clean LF checkout:
api 1073 of 1084 pass (11 POSIX-only failures); frontend 10091 of 10101 pass. Suites
`History.grow`, `health-sync`, `useStore.tabs-owner` fail only under full-suite load and pass
when run alone.
