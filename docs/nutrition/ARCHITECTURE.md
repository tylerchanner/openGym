# Nutrition extension: architecture

This fork adds food logging, a personal food database, recipes, a pantry, a meal planner,
shopping lists and nutrition analytics to openGym. This page explains how it is built and why.
It is written for whoever maintains the fork, including when an upstream release is merged in.

## Decisions

### 1. Storage: one SQLite file per profile, using Node's built-in `node:sqlite`

What upstream does today: every profile is one JSON document (`DATA_DIR/state-<uid>.json`). The
client holds the whole document in its Zustand store and syncs it field by field
(`lib/sync-merge.js`, `api/sync-stamps.js`).

Nutrition data is relational: servings, aliases and pantry batches belong to foods, ingredients
belong to recipes, and diary entries, plans and shopping items point at foods and recipes. A
diary grows by roughly 10 rows a day, every day. Putting all of this in the state document would:

- make every workout sync carry the whole food diary,
- need new merge rules in two hand-copied files (`sync-merge.js` and `sync-stamps.js`),
  which is the part of upstream that changes most often,
- give no referential integrity, indexes or transactions.

So nutrition lives in **`DATA_DIR/nutrition/<uid>.sqlite`**, one file per profile:

- **No new dependency.** `node:sqlite` is part of Node (22.13+, and the images use Node 26).
  The Raspberry Pi needs nothing new: no native module to compile, no extra service.
- **Isolation by construction.** A request only ever opens its own profile's file, so one profile
  cannot reach another's rows, whatever a query does.
- **Integrity.** Foreign keys are on (`PRAGMA foreign_keys = ON`). Writes that touch several
  tables (logging and deducting stock, preparing a batch) run in one transaction. WAL journal
  mode and `synchronous = NORMAL` suit an SD card or SSD on a Pi.
- **Migrations** are numbered SQL steps in `api/nutrition/migrations.js`. The file records its
  version in `PRAGMA user_version` and each step runs in its own transaction. Migrations only
  ever add to the file and never touch `state-<uid>.json`. Migration 1 creates the tables below;
  migration 2 adds `diary.serving_id`, so an entry logged by a serving remembers which one.
- **Backups.** `./data` is still the whole backup. A consistent copy of a live database is taken
  with `VACUUM INTO` (the backup endpoint and `api/nutrition/backup-cli.mjs`, which ships in the api image), and JSON and CSV
  exports cover the open-format side.
- **Account deletion** removes the file (one line in `removeAccount` in `api/server.js`).

We rejected PostgreSQL and Redis: both are another container on a Pi, for a single-user workload.
We also rejected a second JSON document per profile with `durable.js` writes. It would have no
integrity or indexes, and every write would rewrite the whole diary.

**What this costs.** Nutrition needs the server. A phone app running on its own, with no server,
does not show the Food tab. The paired phone apps and the web app use it over the same session
as everything else.

### 2. One copy of the arithmetic, shared by server and client

All nutrition arithmetic is pure ES modules in **`api/nutrition/core/`**. The server uses them
to compute and store values. The frontend imports the same files (the way `lib/coach-local.js`
imports `api/coach/core/`) to show live previews while you type. No LLM ever does arithmetic.
The AI returns food ids, quantities and units, and these modules turn them into calories.

`web/Dockerfile` copies `api/nutrition/core/` next to `api/coach/core/` for the frontend build.

### 3. API: one RPC route plus a small number of GET routes

Upstream's router is a flat lookup keyed by `'METHOD /path'`, and `openapi-routes.test.js`
requires every key to be documented. Nutrition adds:

| Route | Purpose |
|---|---|
| `POST /api/nutrition/rpc` | Every read and write: `{ op, args }` → `{ data }` |
| `GET /api/nutrition/photo?id=` | A stored product or label photo (JPEG or WebP) |
| `GET /api/nutrition/export?format=json\|csv&what=all\|diary\|foods\|recipes\|pantry` | A download |
| `GET /api/nutrition/backup` | A consistent SQLite snapshot of the profile's file |

Every operation is listed in `api/nutrition/ops.js` with an argument validator. An unknown op is
a 400. All routes need a signed-in session (a cookie, or a paired phone's bearer token), and the
CSRF check is upstream's own `csrfOk`. This keeps the upstream router diff to one spread line.

### 4. AI: reuse the Coach's provider, with a nutrition adapter

The admin configures the AI once, in Admin → AI Coach. Nutrition reads the same settings
(`api/coach/config.js`): the provider, base URL, model, extra headers and encrypted
credential, so the key never reaches the browser. It follows the Coach's spending rules too: a
personal credential is bound to the first profile that spends it, and nutrition calls count
towards the Coach's server-wide daily cap, besides nutrition's own per-profile cap
(`NUTRITION_AI_DAILY`) and at most two requests in flight per profile. Each call is reserved
before the provider is asked, so parallel requests cannot slip past a cap. The Coach's HTTP adapters send text only and
wrap every prompt in the Coach's system prompt. So `api/nutrition/ai.js` builds its own request
bodies for the four HTTPS providers (Anthropic, OpenAI, Gemini, OpenAI-compatible) and adds
image parts when a photo is sent.

- Output is always JSON, schema-guided, and **validated by our code**
  (`api/nutrition/core/ai-schemas.js`). An answer that fails validation is an error shown to
  the user, never a partial save.
- The model gets **only a shortlist**: the 30 or so saved foods that a deterministic fuzzy
  search found for the words in the request, plus recipe names and recent meal names. It never
  gets the whole database.
- The model can only **propose**. Every proposal goes back to the app, which checks that ids
  exist in this profile, computes nutrition from stored data and shows it for confirmation.
  The one exception is "instant logging", which is off by default: an unambiguous request
  that resolves entirely to verified foods saves straight away, with an undo.
- If the model does not accept images (the provider answers 400 for image content), the app
  says so and offers manual entry or a barcode lookup instead.
- When the Coach is not configured, every AI button is hidden and the rest of nutrition works
  normally.
- Providers that run as a separate process (Claude Agent SDK, Codex CLI) are not used for
  nutrition. They cannot take images, and the Coach's process isolation is built for its own
  jobs. The in-repo `fixture` provider returns canned answers, for tests and demos.

What is sent to the provider is listed in [PRIVACY.md](PRIVACY.md).

### 5. Frontend: one lazy-loaded area under `/food`

Everything lives in `frontend/src/nutrition/`. The upstream files gain only these lines:

- `App.jsx`: one lazy import and one `<Route path="/food/*">`.
- `components/TabBar.jsx`: a **Food** tab.
- `components/Icon.jsx`: two icons (`food`, `basket`).

The tab and the route appear only when `GET /api/config` (signed in) carries
`nutrition: { on: true }`, which the server sends only when `NUTRITION=on`. It is off by
default in code, so a server built from this tree answers `/api/config` exactly as upstream's
does (upstream's own tests pin that answer); `docker-compose.nutrition.yml` switches it on. It is not an entry in
upstream's Settings → Modules: that page needs copy for every module in all 19 locale packs, and
upstream's own tests pin the exact list of modules and tabs. Gating on the server flag keeps
those tests as they are, because they run without a server.

Strings use `nt()` from `nutrition/i18n.js`, not upstream's `t()`. Upstream's
`check-source-strings --strict` requires every `t()` literal to exist in all 19 locale packs.
Adding hundreds of nutrition strings to those packs would put a merge conflict in every
upstream release. Nutrition is English-only for now, and `nt()` is ready for packs of its own.

The data is fetched from the server and kept in memory by `nutrition/store.js`, a small cache
of what is on screen. It is not stored in upstream's persisted state.

### 6. Upstream compatibility

- Custom code lives in new directories: `api/nutrition/`, `frontend/src/nutrition/`,
  `docs/nutrition/`, and the test files `api/test/nutrition-*.test.js`.
- [UPSTREAM.md](UPSTREAM.md) lists every edit to an upstream file. Each one is small and marked
  with a `nutrition:` comment.
- `.github/workflows/upstream-sync.yml` runs every week (or by hand): it merges `upstream/main`
  into a temporary branch, runs every test suite and the checks, and opens a pull request with
  the report. It never merges into `main` and never deploys.
- Upstream's own nutrition plan is a separate app (openNutrition, private beta), read through the
  `opennutrition.summary.v1` daily summary (`api/sources/nutrition.js`). Our `diary.range`
  produces the same per-day fields, so serving that contract from this module later is a small
  adapter (see STATUS.md, outstanding work).

## Data model

All tables are in the profile's own file, so no table has a `uid` column. Ids are short random
strings. Times are milliseconds since the epoch. Dates are local `YYYY-MM-DD` strings, the way
the diary shows them. Nutrient values are numbers or `NULL`. **`NULL` means unknown and is never
read as 0.** Totals report which nutrients were incomplete.

Nutrient keys (`api/nutrition/core/nutrients.js`): `kcal, protein, carbs, fat, satFat, fibre,
sugars, salt`, plus an optional `micros` map (`{ "vitaminC_mg": 12 }`).

```
foods            id PK, name, brand, retailer, category, kind, barcode (indexed), basis 'g'|'ml',
                 per100 JSON (nutrient map per 100 g/ml), package_size, price, source,
                 verified, favourite, archived, notes, product_photo, label_photo,
                 created_at, updated_at, last_used_at, use_count
  kind: generic | branded | supplement | drink | meal_deal | ready_meal
  source: manual | label | barcode | ai | estimate
servings         id PK, food_id FK→foods ON DELETE CASCADE, name, amount (g or ml), variable, position
aliases          food_id FK→foods ON DELETE CASCADE, alias (lower case)   PK(food_id, alias)
recipes          id PK, name, description, servings, prep_min, cook_min, instructions, difficulty,
                 tags JSON, storage, freezable, reheatable, rating, notes, cooked_weight,
                 photo, archived, created_at, updated_at
recipe_items     id PK, recipe_id FK→recipes CASCADE, food_id FK→foods RESTRICT, quantity, unit,
                 serving_id, state 'raw'|'cooked', note, alternatives JSON (food ids), position
diary            id PK, date (indexed), meal, group_id, food_id FK SET NULL, recipe_id FK SET NULL,
                 prepared_id FK SET NULL, name, brand, quantity, unit, amount (g/ml eaten),
                 portion_label, per100 JSON (SNAPSHOT), totals JSON (SNAPSHOT),
                 estimated, source, created_at, updated_at
templates        id PK, name, items JSON [{ foodId|recipeId, quantity, unit, servingId }], created_at
pantry           id PK, food_id FK→foods CASCADE, location, quantity (NULL = not tracked), unit,
                 state 'ok'|'low'|'out', purchased, expires, opened, min_level, notes,
                 created_at, updated_at
prepared         id PK, recipe_id FK SET NULL, name, portions_total, portions_left, per_portion JSON,
                 portion_weight, location, made_on, expires, notes, created_at
stock_events     id PK, at, kind 'consume'|'discard'|'prepare'|'purchase'|'adjust'|'restore',
                 pantry_id, prepared_id, diary_id, delta, unit, note
                 UNIQUE(diary_id, pantry_id) and UNIQUE(diary_id, prepared_id)
plan             id PK, date (indexed), meal, recipe_id, food_id, prepared_id, quantity, unit,
                 serving_id, leftover, note, logged_group, position
shopping_lists   id PK, name, reusable, created_at, updated_at
shopping_items   id PK, list_id FK CASCADE, food_id FK SET NULL, name, quantity, unit, packs,
                 category, retailer, price, checked, position, source 'manual'|'plan'
settings         key PK, value JSON   (targets, preferences, meals, ai, stock)
ai_log           id PK, at, kind, summary, ok, error   (no photos, no full prompts; 90 days)
photos           id PK, kind, mime, bytes BLOB, created_at
```

### Snapshots

A diary entry stores the food's `per100` values **as they were when logged**, plus its own
totals. Editing or deleting the food afterwards changes nothing in the diary. Changing an
entry's quantity recomputes the totals from that entry's own snapshot.

### Stock and double counting

- Logging a saved food can deduct it from the pantry. This is set per profile under
  `stock.mode`: `off` (the default), `ask` (the app proposes deductions and you confirm) or
  `auto`.
- **Logging a recipe serving** without a cooked batch takes that share of its ingredients, in
  the same `ask` or `auto` mode. While a cooked batch of that recipe still has portions left,
  logging the recipe takes nothing: the serving is assumed to come from the batch, whose
  ingredients were already taken out.
- **Preparing a recipe** (`recipes.prepare`) deducts its raw ingredients once and creates a
  `prepared` batch with N portions.
- **Logging a portion of a prepared batch** reduces `portions_left` and never touches the raw
  ingredients again.
- Each deduction is a `stock_events` row tied to the diary entry that caused it. The unique
  constraints make a second deduction for the same entry impossible. Deleting the entry restores
  exactly what it took.
- Stock does not have to be exact. A pantry row with `quantity = NULL` is tracked as
  `ok`/`low`/`out` only, and is never deducted by amount.

### Targets

`settings.targets` = `{ mode: 'same'|'split', rest: {kcal, protein, carbs, fat, fibre}, training:
{...}, exerciseCalories: false }`. The client decides whether a date is a training day from
upstream's own data (a logged workout that day, else a routine planned for that weekday), and
passes `dayType` to ops that need targets. Exercise calories are never added unless
`exerciseCalories` is on.
