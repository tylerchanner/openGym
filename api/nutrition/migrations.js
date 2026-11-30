/* Numbered schema steps, tracked in PRAGMA user_version. Each runs in its own transaction, so a
 * file is always at a whole version. Migrations only ever add to the file. The tables are
 * described in docs/nutrition/ARCHITECTURE.md ("Data model"); dates are local YYYY-MM-DD text,
 * times are epoch milliseconds, JSON columns are TEXT. A NULL nutrient means unknown. */

const V1 = `
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('product','label','recipe')),
  mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  bytes BLOB NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE foods (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  brand TEXT NOT NULL DEFAULT '',
  retailer TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'generic' CHECK (kind IN ('generic','branded','supplement','drink','meal_deal','ready_meal')),
  barcode TEXT,
  basis TEXT NOT NULL DEFAULT 'g' CHECK (basis IN ('g','ml')),
  per100 TEXT NOT NULL DEFAULT '{}',
  package_size REAL CHECK (package_size IS NULL OR package_size > 0),
  price REAL CHECK (price IS NULL OR price >= 0),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','label','barcode','ai','estimate')),
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
  favourite INTEGER NOT NULL DEFAULT 0 CHECK (favourite IN (0,1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  notes TEXT NOT NULL DEFAULT '',
  product_photo TEXT REFERENCES photos(id) ON DELETE SET NULL,
  label_photo TEXT REFERENCES photos(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_used_at INTEGER,
  use_count INTEGER NOT NULL DEFAULT 0 CHECK (use_count >= 0)
);
CREATE INDEX foods_barcode ON foods(barcode);
CREATE INDEX foods_name ON foods(name);

CREATE TABLE servings (
  id TEXT PRIMARY KEY,
  food_id TEXT NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  amount REAL CHECK (amount IS NULL OR amount > 0),
  variable INTEGER NOT NULL DEFAULT 0 CHECK (variable IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX servings_food ON servings(food_id);

CREATE TABLE aliases (
  food_id TEXT NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
  alias TEXT NOT NULL CHECK (length(alias) BETWEEN 1 AND 60),
  PRIMARY KEY (food_id, alias)
);

CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '',
  servings REAL NOT NULL DEFAULT 1 CHECK (servings > 0),
  prep_min REAL CHECK (prep_min IS NULL OR prep_min >= 0),
  cook_min REAL CHECK (cook_min IS NULL OR cook_min >= 0),
  instructions TEXT NOT NULL DEFAULT '',
  difficulty TEXT CHECK (difficulty IS NULL OR difficulty IN ('easy','medium','hard')),
  tags TEXT NOT NULL DEFAULT '[]',
  storage TEXT NOT NULL DEFAULT '',
  freezable INTEGER NOT NULL DEFAULT 0 CHECK (freezable IN (0,1)),
  reheatable INTEGER NOT NULL DEFAULT 0 CHECK (reheatable IN (0,1)),
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  notes TEXT NOT NULL DEFAULT '',
  cooked_weight REAL CHECK (cooked_weight IS NULL OR cooked_weight > 0),
  photo TEXT REFERENCES photos(id) ON DELETE SET NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- serving_id has no foreign key on purpose: a serving that was removed must show up as a
-- problem on the recipe (core/nutrients.js says so), not silently turn into the first serving.
CREATE TABLE recipe_items (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  food_id TEXT NOT NULL REFERENCES foods(id) ON DELETE RESTRICT,
  quantity REAL NOT NULL CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT 'g' CHECK (unit IN ('g','ml','kg','l','serving','package')),
  serving_id TEXT,
  state TEXT NOT NULL DEFAULT 'raw' CHECK (state IN ('raw','cooked')),
  note TEXT NOT NULL DEFAULT '',
  alternatives TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX recipe_items_recipe ON recipe_items(recipe_id);

CREATE TABLE prepared (
  id TEXT PRIMARY KEY,
  recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  portions_total REAL NOT NULL CHECK (portions_total > 0),
  portions_left REAL NOT NULL CHECK (portions_left >= 0),
  per_portion TEXT NOT NULL DEFAULT '{}',
  portion_weight REAL CHECK (portion_weight IS NULL OR portion_weight > 0),
  location TEXT NOT NULL DEFAULT 'fridge',
  made_on TEXT,
  expires TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- A diary line is a SNAPSHOT: per100 and totals are what they were when it was logged.
-- unit_amount (g/ml in one unit) and unit_totals (totals of one unit, for entries with no per100)
-- let diary.update recompute from the entry itself, without drift and without the food.
CREATE TABLE diary (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  meal TEXT NOT NULL,
  group_id TEXT NOT NULL,
  food_id TEXT REFERENCES foods(id) ON DELETE SET NULL,
  recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
  prepared_id TEXT REFERENCES prepared(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL CHECK (quantity >= 0),
  unit TEXT NOT NULL,
  amount REAL,
  unit_amount REAL,
  portion_label TEXT NOT NULL DEFAULT '',
  per100 TEXT,
  unit_totals TEXT,
  totals TEXT NOT NULL,
  estimated INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0,1)),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','quick','ai','photo','plan','template','copy')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX diary_date ON diary(date);
CREATE INDEX diary_group ON diary(group_id);

CREATE TABLE templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  items TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE pantry (
  id TEXT PRIMARY KEY,
  food_id TEXT NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
  location TEXT NOT NULL DEFAULT 'cupboard',
  quantity REAL CHECK (quantity IS NULL OR quantity >= 0),
  unit TEXT NOT NULL DEFAULT 'g' CHECK (unit IN ('g','ml','kg','l','serving','package','item')),
  state TEXT NOT NULL DEFAULT 'ok' CHECK (state IN ('ok','low','out')),
  purchased TEXT,
  expires TEXT,
  opened TEXT,
  min_level REAL CHECK (min_level IS NULL OR min_level >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX pantry_food ON pantry(food_id);

-- Every deduction is tied to what caused it. The unique indexes make a second deduction for the
-- same diary entry impossible, and deleting the entry puts back exactly what it took.
CREATE TABLE stock_events (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('consume','discard','prepare','purchase','adjust','restore')),
  pantry_id TEXT REFERENCES pantry(id) ON DELETE SET NULL,
  prepared_id TEXT REFERENCES prepared(id) ON DELETE SET NULL,
  diary_id TEXT REFERENCES diary(id) ON DELETE CASCADE,
  delta REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX stock_events_diary_pantry ON stock_events(diary_id, pantry_id);
CREATE UNIQUE INDEX stock_events_diary_prepared ON stock_events(diary_id, prepared_id);
CREATE UNIQUE INDEX stock_events_prepare_pantry ON stock_events(prepared_id, pantry_id) WHERE kind = 'prepare';
CREATE INDEX stock_events_diary ON stock_events(diary_id);

CREATE TABLE plan (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  meal TEXT NOT NULL,
  recipe_id TEXT REFERENCES recipes(id) ON DELETE CASCADE,
  food_id TEXT REFERENCES foods(id) ON DELETE CASCADE,
  prepared_id TEXT REFERENCES prepared(id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'serving',
  serving_id TEXT,
  leftover INTEGER NOT NULL DEFAULT 0 CHECK (leftover IN (0,1)),
  note TEXT NOT NULL DEFAULT '',
  logged_group TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  CHECK (recipe_id IS NOT NULL OR food_id IS NOT NULL OR prepared_id IS NOT NULL)
);
CREATE INDEX plan_date ON plan(date);

CREATE TABLE shopping_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  reusable INTEGER NOT NULL DEFAULT 0 CHECK (reusable IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE shopping_items (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
  food_id TEXT REFERENCES foods(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  quantity REAL CHECK (quantity IS NULL OR quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  packs INTEGER CHECK (packs IS NULL OR packs >= 0),
  category TEXT NOT NULL DEFAULT '',
  retailer TEXT NOT NULL DEFAULT '',
  price REAL CHECK (price IS NULL OR price >= 0),
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','plan')),
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX shopping_items_list ON shopping_items(list_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- What was asked of the AI and whether it worked: never the prompt, never an image.
CREATE TABLE ai_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  ok INTEGER NOT NULL CHECK (ok IN (0,1)),
  error TEXT NOT NULL DEFAULT ''
);
CREATE INDEX ai_log_at ON ai_log(at);
`;

/** Ordered. Never edit a released step: add the next number. */
// v2: a diary line remembers which serving of the food it was logged by (the entry editor needs it).
const V2 = `ALTER TABLE diary ADD COLUMN serving_id TEXT;`;

export const MIGRATIONS = [{ version: 1, sql: V1 }, { version: 2, sql: V2 }];
export const LATEST = MIGRATIONS[MIGRATIONS.length - 1].version;

export const versionOf = db => db.prepare('PRAGMA user_version').get().user_version;

/** Bring the file up to LATEST. Re-running is a no-op; a file from a newer build is refused. */
export function migrate(db) {
  const at = versionOf(db);
  if (at > LATEST) throw new Error(`this nutrition file is version ${at}, newer than this server understands (${LATEST})`);
  for (const m of MIGRATIONS) {
    if (m.version <= at) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(m.sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
      throw e;
    }
  }
  return versionOf(db);
}
