/* Per-profile settings: targets, meals, preferences, AI and stock switches, currency.
 * Stored as one row per top-level key. A patch is merged into what is stored, then every field is
 * rebuilt from known keys only, so nothing a client sends outside this list is ever kept. */
import { bad, plain, str, numv, bool, oneOf, arr, unj, j, isObj, MEAL_RE } from './common.js';
import { tx } from './db.js';

const TARGET_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'];
const blankTargets = () => Object.fromEntries(TARGET_KEYS.map(k => [k, null]));
export const defaults = () => ({
  targets: { mode: 'same', rest: blankTargets(), training: blankTargets(), exerciseCalories: false },
  meals: [
    { id: 'breakfast', name: 'Breakfast', on: true }, { id: 'lunch', name: 'Lunch', on: true },
    { id: 'dinner', name: 'Dinner', on: true }, { id: 'snacks', name: 'Snacks', on: true },
    { id: 'drinks', name: 'Drinks', on: false }, { id: 'supplements', name: 'Supplements', on: false }
  ],
  preferences: { goals: [], likes: [], dislikes: [], avoid: [], notes: '', mealsPerDay: null, highProtein: false },
  ai: { instantLog: false, keepPhotos: false },
  stock: { mode: 'off' },
  currency: 'GBP'
});
export const SETTING_KEYS = Object.keys(defaults());
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const targetSet = (v, name, base) => {
  plain(v, name);
  const out = { ...base };
  for (const k of TARGET_KEYS) if (has(v, k)) out[k] = numv(v[k], `${name}.${k}`, { max: 20000 });
  return out;
};
const words = (v, name) => arr(v, name, 40).map((s, i) => str(s, `${name}[${i}]`, { max: 60, req: true }));

const rules = {
  targets(v, cur) {
    plain(v, 'targets');
    return {
      mode: has(v, 'mode') ? oneOf(v.mode, 'targets.mode', ['same', 'split']) : cur.mode,
      rest: has(v, 'rest') ? targetSet(v.rest, 'targets.rest', cur.rest) : cur.rest,
      training: has(v, 'training') ? targetSet(v.training, 'targets.training', cur.training) : cur.training,
      exerciseCalories: has(v, 'exerciseCalories') ? bool(v.exerciseCalories, 'targets.exerciseCalories') : cur.exerciseCalories
    };
  },
  meals(v) {
    const list = arr(v, 'meals', 20);
    const seen = new Set();
    return list.map((m, i) => {
      plain(m, `meals[${i}]`);
      const id = str(m.id, `meals[${i}].id`, { max: 40, req: true });
      if (!MEAL_RE.test(id)) throw bad(`meals[${i}].id is not a valid meal id`);
      if (seen.has(id)) throw bad('two meals have the same id');
      seen.add(id);
      return { id, name: str(m.name, `meals[${i}].name`, { max: 40, req: true }), on: bool(m.on, `meals[${i}].on`, true) };
    });
  },
  preferences(v, cur) {
    plain(v, 'preferences');
    const out = { ...cur };
    for (const k of ['goals', 'likes', 'dislikes', 'avoid']) if (has(v, k)) out[k] = words(v[k], `preferences.${k}`);
    if (has(v, 'notes')) out.notes = str(v.notes, 'preferences.notes', { max: 2000 });
    if (has(v, 'mealsPerDay')) out.mealsPerDay = numv(v.mealsPerDay, 'preferences.mealsPerDay', { min: 1, max: 10, int: true });
    if (has(v, 'highProtein')) out.highProtein = bool(v.highProtein, 'preferences.highProtein');
    return out;
  },
  ai(v, cur) {
    plain(v, 'ai');
    return {
      instantLog: has(v, 'instantLog') ? bool(v.instantLog, 'ai.instantLog') : cur.instantLog,
      keepPhotos: has(v, 'keepPhotos') ? bool(v.keepPhotos, 'ai.keepPhotos') : cur.keepPhotos
    };
  },
  stock(v, cur) {
    plain(v, 'stock');
    return { mode: has(v, 'mode') ? oneOf(v.mode, 'stock.mode', ['off', 'ask', 'auto']) : cur.mode };
  },
  currency(v) {
    const s = str(v, 'currency', { max: 3, req: true }).toUpperCase();
    if (!/^[A-Z]{3}$/.test(s)) throw bad('currency must be a three-letter code like GBP');
    return s;
  }
};

export function getSettings(db) {
  const out = defaults();
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    if (!has(rules, row.key)) continue;
    const stored = unj(row.value);
    if (stored == null) continue;
    // Stored values were validated on the way in; merging over the defaults keeps a key that a
    // later version adds from being missing in an older file.
    out[row.key] = isObj(out[row.key]) && isObj(stored) ? { ...out[row.key], ...stored } : stored;
  }
  return out;
}

export function setSettings(db, patch) {
  plain(patch, 'patch');
  for (const k of Object.keys(patch)) if (!has(rules, k)) throw bad(`unknown setting ${k.slice(0, 40)}`);
  const cur = getSettings(db);
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const next = {};
  for (const k of Object.keys(patch)) next[k] = rules[k](patch[k], cur[k]);
  tx(db, () => { for (const [k, v] of Object.entries(next)) put.run(k, j(v)); });
  return getSettings(db);
}
