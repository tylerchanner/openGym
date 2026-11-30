# Nutrition API

Every call is `POST /api/nutrition/rpc` with `Content-Type: application/json` and the body
`{ "op": "<name>", "args": { ... } }`. The session is the usual cookie, or a paired phone's
bearer token.

- Success: `200 { "data": ... }`
- Caller mistake: `400 { "error": "<plain sentence>", "code": "<slug>" }`. Codes:
  `bad-args`, `unknown-op`, `not-found`, `conflict`, `ai-off`, `ai-failed`,
  `ai-no-vision`, `lookup-failed`, `too-large`.
- `401` when not signed in. `429 { error, retryAfter }` when the AI daily cap is reached.

Plain GET routes:

- `GET /api/nutrition/photo?id=<photoId>`: the image bytes (`image/jpeg` or `image/webp`).
- `GET /api/nutrition/export?format=json|csv&what=all|diary|foods|recipes|pantry`: a download.
  CSV is available for `diary`, `foods`, `recipes` and `pantry`.
- `GET /api/nutrition/backup`: a consistent SQLite copy (`VACUUM INTO`) of this profile's file.

Dates are local `YYYY-MM-DD`. Times are epoch milliseconds. Ids are strings.

## Shapes

```js
Nutrients = { kcal, protein, carbs, fat, satFat, fibre, sugars, salt, micros? }  // numbers or null
Totals    = Nutrients & { incomplete: string[] }   // keys some contributing item did not know

Food = {
  id, name, brand, retailer, category,
  kind: 'generic'|'branded'|'supplement'|'drink'|'meal_deal'|'ready_meal',
  barcode, basis: 'g'|'ml', per100: Nutrients,
  servings: [{ id, name, amount, variable }],   // amount in g/ml; variable = "weigh it each time"
  aliases: string[], packageSize, price,        // price per package, in the profile's currency
  source: 'manual'|'label'|'barcode'|'ai'|'estimate', verified: bool, favourite: bool, archived: bool,
  notes, productPhoto, labelPhoto,              // photo ids or null
  createdAt, updatedAt, lastUsedAt, useCount
}

Entry = {                                       // one diary line, a SNAPSHOT
  id, date, meal, groupId, foodId, recipeId, preparedId,
  name, brand, quantity, unit, servingId,       // servingId: the serving a 'serving' line was logged by (else null)
  amount,          // amount = g/ml eaten, when known
  portionLabel,                                 // "1 scoop", "0.5 serving", "350 g"
  per100,                                       // snapshot, null for quick entries and recipe servings
  totals: Totals, estimated: bool,
  source: 'manual'|'quick'|'ai'|'photo'|'plan'|'template'|'copy',
  createdAt, updatedAt
}

Recipe = {
  id, name, description, servings, prepMin, cookMin, instructions, difficulty: 'easy'|'medium'|'hard'|null,
  tags: string[], storage, freezable, reheatable, rating (1-5|null), notes, cookedWeight, photo, archived,
  items: [{ id, foodId, quantity, unit, servingId, state: 'raw'|'cooked', note, alternatives: foodId[] }],
  nutrition                                    // recipeNutrition() from core/recipe.js, on get/list
}

PantryItem = { id, foodId, food: {id,name,brand,basis,packageSize}, location, quantity|null, unit,
  state: 'ok'|'low'|'out', purchased, expires, opened, minLevel, notes, createdAt, updatedAt }
StockLine  = { foodId, name, basis: 'g'|'ml', amount|null }   // what the person reads: "Chicken breast fillets: 500 g"
                                                              // (amount is g/ml, null when a pantry unit has no known size)
Prepared   = { id, recipeId, name, portionsTotal, portionsLeft, perPortion: Totals, portionWeight,
  location, madeOn, expires, notes, createdAt }
PlanEntry  = { id, date, meal, recipeId, foodId, preparedId, quantity, unit, servingId, leftover,
  note, loggedGroup, position, name, totals }   // name and totals are computed on read
  // exactly one of recipeId, foodId, preparedId; unit: recipe 'serving', prepared 'portion' or 'g', food any
  // food unit. `leftover` is a flag on one of those (already cooked: no shopping), not a row of its own.
ShoppingList = { id, name, reusable, createdAt, updatedAt, items: [ShoppingItem] }
ShoppingItem = { id, listId, foodId, name, quantity, unit, packs, packageSize, category, retailer, price,
  checked, position, source: 'manual'|'plan', note, maybeHave }
  // packageSize: the linked food's pack size (computed on read); maybeHave: a plan row for food the pantry
  // only knows as "ok" with no amount (computed on read). Send listId and name (or foodId) to add one.
Settings = {
  targets: { mode: 'same'|'split', rest: {kcal,protein,carbs,fat,fibre}, training: {...}, exerciseCalories: false },
  meals: [{ id, name, on }],      // default breakfast (on), lunch, dinner, snacks, drinks, supplements; custom ones added
  preferences: { goals: string[], likes: string[], dislikes: string[], avoid: string[], notes, mealsPerDay, highProtein: bool },
  ai: { instantLog: false, keepPhotos: false },
  stock: { mode: 'off'|'ask'|'auto' },
  currency: 'GBP'
}
```

A diary item to log (`LogItem`) is exactly one of:

```js
{ foodId, quantity, unit: 'g'|'ml'|'kg'|'l'|'serving'|'package', servingId? }
{ recipeId, servings } | { recipeId, grams }
{ preparedId, portions } | { preparedId, grams }
{ quick: { name, kcal, protein?, carbs?, fat? } }       // no product information
{ estimate: { name, grams, per100: Nutrients } }         // photo estimate, saved as estimated
```

## Operations

| op | args | data |
|---|---|---|
| `settings.get` | | `Settings` |
| `settings.set` | `{ patch }` (deep merged, validated) | `Settings` |
| `foods.search` | `{ q, limit?, includeArchived? }` | `Food[]` (core/match.js `search`) |
| `foods.quick` | | `{ favourites: Food[], recent: Food[], frequent: Food[], recipes: Recipe[], templates: Template[], prepared: Prepared[] }` |
| `foods.get` | `{ id }` | `Food` |
| `foods.save` | `{ food }` (no id = create) | `Food` |
| `foods.duplicate` | `{ id }` | `Food` |
| `foods.archive` | `{ id, archived }` | `Food` |
| `foods.favourite` | `{ id, favourite }` | `Food` |
| `foods.barcode` | `{ code }` | `{ local: Food\|null, external: Draft\|null, error? }`. Local first, then Open Food Facts |
| `photos.put` | `{ dataUrl, kind: 'product'\|'label'\|'recipe' }` (JPEG/WebP, ≤ 1.5 MB) | `{ id }` |
| `photos.delete` | `{ id }` | `{ ok }` |
| `diary.day` | `{ date, dayType? }` | `{ date, entries: Entry[], totals, byMeal: {[meal]: Totals}, targets, remaining }` |
| `diary.range` | `{ from, to }` (≤ 366 days) | `[{ date, count, totals }]`, one row per day, zeros for empty days |
| `diary.add` | `{ date, meal, items: LogItem[], source?, stock?: 'off'\|'ask'\|'auto' }` | `{ groupId, entries, stock: { applied: [AppliedLine], proposed: [Proposal] } }`. A saved food, and a recipe served without a prepared batch, take from the pantry (stock mode `auto` now, `ask` proposed); a prepared portion never does |
| `diary.update` | `{ id, quantity?, unit?, servingId?, meal?, date? }` (recomputed from the entry's own snapshot; a serving entry keeps its `servingId`) | `Entry` |
| `diary.delete` | `{ id }` or `{ groupId }` | `{ deleted, restored }` (stock it took is put back) |
| `diary.copy` | `{ fromDate, fromMeal?, toDate, toMeal? }` | `{ groupId, entries }` |
| `stock.apply` | `{ diaryId \| preparedId, deductions: [{ pantryId, delta }] }` (confirms an `ask` proposal: take `deductions` from a `Proposal`) | `{ applied: [{ pantryId, delta, unit }] }` |
| `templates.list` / `templates.save {template}` / `templates.delete {id}` | | `Template = { id, name, items: LogItem[] }` |
| `templates.log` | `{ id, date, meal }` | as `diary.add` |
| `recipes.list` | `{ q?, includeArchived? }` | `Recipe[]` with `nutrition` |
| `recipes.get` | `{ id, servings? }` (servings = scaled view) | `Recipe` |
| `recipes.save` | `{ recipe }` | `Recipe` |
| `recipes.archive` | `{ id, archived }` | `Recipe` |
| `recipes.delete` | `{ id }` (refused if logged or planned: archive instead) | `{ ok }` |
| `recipes.prepare` | `{ id, servings?, cookedWeight?, location?, expires?, stock?: 'off'\|'ask'\|'auto' }` | `{ prepared: Prepared, stock: { applied: [AppliedLine], proposed: [Proposal], shortfall: [{ foodId, name, short, unit }] } }` |
| `pantry.list` | | `{ items: PantryItem[], prepared: Prepared[], alerts: { low, expiring, expired } }`; each alert list holds PantryItem rows |
| `pantry.save` | `{ item }` | `PantryItem` |
| `pantry.adjust` | `{ id, delta?, quantity?, state?, reason: 'consume'\|'discard'\|'adjust' }` | `PantryItem` |
| `pantry.move` | `{ id, location }` | `PantryItem` |
| `pantry.delete` | `{ id }` | `{ ok }` |
| `pantry.add` | `{ items: [{ foodId, quantity?, unit, location, expires?, purchased? }] }` | `PantryItem[]` |
| `prepared.save` / `prepared.adjust { id, delta, reason }` / `prepared.delete { id }` | | `Prepared` |
| `plan.range` | `{ from, to }` | `{ entries: PlanEntry[], days: [{ date, totals }] }` |
| `plan.save` | `{ entry }` | `PlanEntry` |
| `plan.delete` | `{ id }` | `{ ok }` |
| `plan.move` | `{ id, date, meal }` | `PlanEntry` |
| `plan.copy` | `{ from, to, toStart }` (copies the range, shifted) | `PlanEntry[]` |
| `plan.log` | `{ id }` | as `diary.add` (sets `loggedGroup`; the plan row is otherwise unchanged) |
| `shopping.lists` | | `ShoppingList[]` without items, each with `itemCount` and `checkedCount` |
| `shopping.get` | `{ id }` | `ShoppingList` |
| `shopping.save` | `{ list }` (`id` to rename or change `reusable`; a field left out keeps its value) | `ShoppingList` |
| `shopping.delete` | `{ id }` | `{ ok }` |
| `shopping.item` | `{ item }` (create or update one row) | `ShoppingItem` |
| `shopping.removeItem` | `{ id }` | `{ ok }` |
| `shopping.generate` | `{ from, to, name?, listId? }` (from the plan, less pantry stock, core/stock.js) | `{ list: ShoppingList, covered, problems }` |
| `shopping.frequent` | | `[{ foodId, name, times }]` |
| `shopping.toPantry` | `{ listId, itemIds, location? }` | `PantryItem[]` |
| `suggest` | `{ date, dayType?, filters?, text?, useAi? }`; `filters` = `{ maxMinutes, exclude: string[], include: string[], readyNow, portable, batchDays, highProtein }` (`batchDays: 3` keeps recipes that make 3+ servings and keep; `highProtein` favours protein) | `{ remaining, filters, results: [Suggestion], ideas: [{ name, why, uses, saved }], ai: bool }` |
| `analytics.days` | `{ from, to }` | `{ days: [{ date, count, totals }], planned: [{ date, totals }] }` (`days` is what `diary.range` gives) |
| `ai.status` | | `{ available, provider, providerLabel, sends: string, used, cap }`; `sends` is a plain sentence saying what leaves the server (empty when the AI is off), shown to the person as it is |
| `ai.log` | `{ text, date, meal? }` | `{ proposal: [ResolvedItem], meal, question, repeat?, instant: bool }` |
| `ai.label` | `{ images: dataUrl[] (≤ 4), hint? }` | `{ products: [Draft] }` |
| `ai.meal` | `{ image, text? }` | `{ items: [{ name, grams, per100, foodId?, confidence }], caveat, estimated: true }` |
| `ai.recipe` | `{ text }` | `{ draft: Recipe (unsaved: id null, with nutrition), unmatched: [{ said, quantity, unit }] }` |
| `ai.plan` | `{ from, to, text? }` | `{ entries: PlanEntry[] (unsaved), note }` |
| `backup.export` | | the whole profile's nutrition data as JSON (`{ version, exportedAt, ... }`) |
| `backup.import` | `{ data, mode: 'merge'\|'replace' }` | `{ counts }` |

```js
ResolvedItem = {
  said, status: 'ok'|'ambiguous'|'unmatched'|'needs-quantity',
  item: LogItem|null,                 // ready for diary.add when status is 'ok'
  name, portionLabel, totals,         // computed by the server from stored data
  candidates: [{ id, name, brand }],  // for 'ambiguous' and 'unmatched'
  verified: bool
}
Draft = Food without id, plus { estimated: string[], missing: string[], warnings: string[] }
        // `servings` is a list ([] or one { id: null, name, amount, variable }); there is no `serving` or `servingSize`
AppliedLine = { diaryId | preparedId, pantryId, delta, unit } & StockLine   // delta in the pantry row's own unit
Proposal    = { diaryId | preparedId, deductions: [{ pantryId, delta, unit }], shortfall, untracked? } & StockLine
Suggestion = { kind: 'prepared'|'recipe', id, name, perServing: Totals, minutes, canMakeNow,
  missing: [{ foodId, name }], expiring: string[], score, reasons: string[], why? }
```
