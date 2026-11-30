/* The pantry, prepared batches and the primitives that move stock (stock_events). Whatever
 * deducts anything goes through bumpPantry / bumpPrepared, so the arithmetic is in one place and
 * every change is recorded against what caused it. */
import { NUTRIENTS, round } from './core/nutrients.js';
import { LOCATIONS, STOCK_UNITS, basePerUnit, stockAlerts } from './core/stock.js';
import { tx } from './db.js';
import { bad, notFound, plain, str, numv, bool, oneOf, arr, id as idv, date, newId, unj, j } from './common.js';
import { loadFoods, foodsMap, mustFood } from './foods.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------- mapping ---------- */

export const pantryFrom = (r, food) => ({
  id: r.id, foodId: r.food_id,
  food: food ? { id: food.id, name: food.name, brand: food.brand, basis: food.basis, packageSize: food.packageSize } : null,
  location: r.location, quantity: r.quantity, unit: r.unit, state: r.state,
  purchased: r.purchased, expires: r.expires, opened: r.opened, minLevel: r.min_level, notes: r.notes,
  createdAt: r.created_at, updatedAt: r.updated_at
});
export const preparedFrom = r => ({
  id: r.id, recipeId: r.recipe_id, name: r.name, portionsTotal: r.portions_total, portionsLeft: r.portions_left,
  perPortion: unj(r.per_portion, {}), portionWeight: r.portion_weight, location: r.location,
  madeOn: r.made_on, expires: r.expires, notes: r.notes, createdAt: r.created_at
});

export function loadPantry(db, foodsById) {
  return db.prepare('SELECT * FROM pantry ORDER BY created_at, id').all().map(r => pantryFrom(r, foodsById[r.food_id]));
}
export const loadPrepared = db => db.prepare('SELECT * FROM prepared ORDER BY COALESCE(expires, \'9999\'), created_at DESC, id').all().map(preparedFrom);
export const loadPreparedOne = (db, pid) => {
  const r = db.prepare('SELECT * FROM prepared WHERE id = ?').get(pid);
  return r ? preparedFrom(r) : null;
};
export function mustPrepared(db, pid) {
  const p = loadPreparedOne(db, pid);
  if (!p) throw notFound('That prepared batch');
  return p;
}
function mustPantry(db, pid) {
  const r = db.prepare('SELECT * FROM pantry WHERE id = ?').get(pid);
  if (!r) throw notFound('That pantry item');
  return r;
}
const pantryItem = (db, pid) => {
  const r = mustPantry(db, pid);
  return pantryFrom(r, loadFoods(db).find(f => f.id === r.food_id));
};

/* ---------- stock primitives ---------- */

export function recordEvent(db, e, now) {
  db.prepare('INSERT INTO stock_events (id, at, kind, pantry_id, prepared_id, diary_id, delta, unit, note) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(newId('e'), now, e.kind, e.pantryId ?? null, e.preparedId ?? null, e.diaryId ?? null, e.delta, e.unit || '', e.note || '');
}

/** Change a tracked row's quantity by `delta` (negative takes out). Never below 0. Returns the
 *  change really made, 0 for an untracked or missing row. */
export function bumpPantry(db, pantryId, delta, now) {
  const r = db.prepare('SELECT quantity, state FROM pantry WHERE id = ?').get(pantryId);
  if (!r || r.quantity == null) return 0;
  const q = Math.max(0, round(r.quantity + delta, 3));
  const state = q <= 0 ? 'out' : r.state === 'out' ? 'ok' : r.state;
  db.prepare('UPDATE pantry SET quantity = ?, state = ?, updated_at = ? WHERE id = ?').run(q, state, now, pantryId);
  return round(q - r.quantity, 3);
}
/** Change a batch's portions left by `delta`, within 0..total. Returns the change really made. */
export function bumpPrepared(db, preparedId, delta) {
  const r = db.prepare('SELECT portions_left, portions_total FROM prepared WHERE id = ?').get(preparedId);
  if (!r) return 0;
  const left = Math.min(r.portions_total, Math.max(0, round(r.portions_left + delta, 3)));
  db.prepare('UPDATE prepared SET portions_left = ? WHERE id = ?').run(left, preparedId);
  return round(left - r.portions_left, 3);
}

/** Deduct for one diary entry. A pair (entry, pantry row) is only ever deducted once: the unique
 *  index says so and this skips a pair already taken. Returns what was really applied. */
export function deductForEntry(db, diaryId, deductions, now) {
  const applied = [];
  for (const d of deductions) {
    if (db.prepare('SELECT 1 FROM stock_events WHERE diary_id = ? AND pantry_id = ?').get(diaryId, d.pantryId)) continue;
    const delta = bumpPantry(db, d.pantryId, d.delta, now);
    if (delta === 0) continue;
    recordEvent(db, { kind: 'consume', pantryId: d.pantryId, diaryId, delta, unit: d.unit }, now);
    applied.push({ pantryId: d.pantryId, delta, unit: d.unit });
  }
  return applied;
}

/** Put back exactly what a diary entry took (pantry rows and prepared portions) and forget the events. */
export function restoreForEntry(db, diaryId, now) {
  let n = 0;
  for (const e of db.prepare('SELECT * FROM stock_events WHERE diary_id = ?').all(diaryId)) {
    if (e.pantry_id) { bumpPantry(db, e.pantry_id, -e.delta, now); n++; }
    else if (e.prepared_id) { bumpPrepared(db, e.prepared_id, -e.delta); n++; }
  }
  db.prepare('DELETE FROM stock_events WHERE diary_id = ?').run(diaryId);
  return n;
}

/* ---------- operations ---------- */

export function listPantry(db, today) {
  const foods = loadFoods(db), byId = foodsMap(foods);
  const items = loadPantry(db, byId);
  const prepared = loadPrepared(db).filter(p => p.portionsLeft > 0);
  return { items, prepared, alerts: stockAlerts(items, byId, today) };
}

function parseItem(db, raw, cur, defaults = {}) {
  const it = plain(raw, 'item');
  const pick = (k, parse, fallback) => (has(it, k) ? parse(it[k]) : cur ? cur[k] : fallback);
  const foodId = has(it, 'foodId') ? idv(it.foodId, 'foodId') : cur ? cur.foodId : idv(undefined, 'foodId');
  const food = mustFood(db, foodId);
  const quantity = pick('quantity', v => numv(v, 'quantity', { max: 1e7 }), null);
  const unit = pick('unit', v => oneOf(v, 'unit', STOCK_UNITS, food.basis), defaults.unit || food.basis);
  if (quantity != null && basePerUnit(unit, food) == null) {
    throw bad(`${food.name} has no ${unit === 'package' ? 'package size' : 'serving size'} set, so its stock cannot be counted in ${unit}`);
  }
  let state = has(it, 'state') ? oneOf(it.state, 'state', ['ok', 'low', 'out']) : cur ? cur.state : 'ok';
  if (!has(it, 'state')) {
    if (quantity != null && quantity <= 0) state = 'out';
    else if (quantity != null && quantity > 0 && state === 'out') state = 'ok';
  }
  return {
    foodId, quantity, unit, state,
    location: pick('location', v => oneOf(v, 'location', LOCATIONS, 'cupboard'), defaults.location || 'cupboard'),
    purchased: pick('purchased', v => date(v, 'purchased', { req: false }), null),
    expires: pick('expires', v => date(v, 'expires', { req: false }), null),
    opened: pick('opened', v => date(v, 'opened', { req: false }), null),
    minLevel: pick('minLevel', v => numv(v, 'minLevel', { max: 1e7 }), null),
    notes: pick('notes', v => str(v, 'notes', { max: 500 }), '')
  };
}

const insertPantry = (db, p, now) => {
  const pid = newId('i');
  db.prepare(`INSERT INTO pantry (id, food_id, location, quantity, unit, state, purchased, expires, opened, min_level, notes, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(pid, p.foodId, p.location, p.quantity, p.unit, p.state, p.purchased, p.expires, p.opened, p.minLevel, p.notes, now, now);
  if (p.quantity != null && p.quantity > 0) recordEvent(db, { kind: 'purchase', pantryId: pid, delta: p.quantity, unit: p.unit }, now);
  return pid;
};

export function savePantry(db, args, now) {
  const raw = plain(args.item, 'item');
  const pid = idv(raw.id, 'item.id', { req: false });
  const curRow = pid ? mustPantry(db, pid) : null;
  const cur = curRow ? pantryFrom(curRow, null) : null;
  const p = parseItem(db, raw, cur);
  if (!pid) return pantryItem(db, tx(db, () => insertPantry(db, p, now)));
  tx(db, () => {
    db.prepare(`UPDATE pantry SET food_id=?, location=?, quantity=?, unit=?, state=?, purchased=?, expires=?, opened=?, min_level=?, notes=?, updated_at=? WHERE id=?`)
      .run(p.foodId, p.location, p.quantity, p.unit, p.state, p.purchased, p.expires, p.opened, p.minLevel, p.notes, now, pid);
  });
  return pantryItem(db, pid);
}

export function addPantry(db, args, now) {
  const list = arr(args.items, 'items', 50);
  if (!list.length) throw bad('items is empty');
  const parsed = list.map(raw => parseItem(db, raw, null));
  const ids = tx(db, () => parsed.map(p => insertPantry(db, p, now)));
  const byId = foodsMap(loadFoods(db));
  return ids.map(pid => pantryFrom(mustPantry(db, pid), byId[mustPantry(db, pid).food_id]));
}

export function adjustPantry(db, args, now) {
  const pid = idv(args.id);
  const row = mustPantry(db, pid);
  const reason = oneOf(args.reason, 'reason', ['consume', 'discard', 'adjust']);
  const delta = numv(args.delta, 'delta', { min: -1e7, max: 1e7 });
  const quantity = numv(args.quantity, 'quantity', { max: 1e7 });
  const state = args.state == null ? null : oneOf(args.state, 'state', ['ok', 'low', 'out']);
  if (delta == null && quantity == null && state == null) throw bad('give a delta, a quantity or a state');
  if (delta != null && quantity != null) throw bad('give either a delta or a quantity, not both');
  if (delta != null && delta > 0 && reason !== 'adjust') throw bad(`${reason} takes stock out: use a negative delta`);
  if (delta != null && row.quantity == null) throw bad('this item is not counted by amount: set a quantity first');
  const food = mustFood(db, row.food_id);
  if (quantity != null && basePerUnit(row.unit, food) == null) throw bad('this item has no usable unit: set a unit first');
  tx(db, () => {
    const before = row.quantity;
    if (quantity != null) {
      const q = round(quantity, 3);
      db.prepare('UPDATE pantry SET quantity = ?, state = ?, updated_at = ? WHERE id = ?')
        .run(q, state || (q <= 0 ? 'out' : row.state === 'out' ? 'ok' : row.state), now, pid);
      if (before == null || q !== before) recordEvent(db, { kind: reason, pantryId: pid, delta: round(q - (before ?? 0), 3), unit: row.unit }, now);
    } else if (delta != null) {
      const applied = bumpPantry(db, pid, delta, now);
      if (state) db.prepare('UPDATE pantry SET state = ? WHERE id = ?').run(state, pid);
      if (applied !== 0) recordEvent(db, { kind: reason, pantryId: pid, delta: applied, unit: row.unit }, now);
    } else {
      db.prepare('UPDATE pantry SET state = ?, updated_at = ? WHERE id = ?').run(state, now, pid);
    }
  });
  return pantryItem(db, pid);
}

export function movePantry(db, args, now) {
  const pid = idv(args.id);
  mustPantry(db, pid);
  db.prepare('UPDATE pantry SET location = ?, updated_at = ? WHERE id = ?').run(oneOf(args.location, 'location', LOCATIONS), now, pid);
  return pantryItem(db, pid);
}
export function deletePantry(db, args) {
  const pid = idv(args.id);
  mustPantry(db, pid);
  db.prepare('DELETE FROM pantry WHERE id = ?').run(pid);
  return { ok: true };
}

/* ---------- prepared batches ---------- */

function cleanPortion(v) {
  plain(v, 'perPortion');
  const out = {};
  for (const k of NUTRIENTS) out[k] = numv(v[k], `perPortion.${k}`, { max: 50000 });
  out.incomplete = Array.isArray(v.incomplete) ? v.incomplete.filter(k => NUTRIENTS.includes(k)) : [];
  return out;
}

export function savePrepared(db, args, now) {
  const raw = plain(args.prepared, 'prepared');
  const pid = idv(raw.id, 'prepared.id', { req: false });
  const cur = pid ? mustPrepared(db, pid) : null;
  const pick = (k, parse, fallback) => (has(raw, k) ? parse(raw[k]) : cur ? cur[k] : fallback);
  const recipeId = pick('recipeId', v => idv(v, 'recipeId', { req: false }), null);
  if (recipeId && !db.prepare('SELECT 1 FROM recipes WHERE id = ?').get(recipeId)) throw notFound('That recipe');
  const total = pick('portionsTotal', v => numv(v, 'portionsTotal', { max: 1000, gt: 0, req: true }), null);
  if (total == null) throw bad('portionsTotal is required');
  const left = pick('portionsLeft', v => numv(v, 'portionsLeft', { max: 1000, req: true }), total);
  if (left > total) throw bad('portionsLeft cannot be more than portionsTotal');
  const p = {
    recipeId, total, left,
    name: pick('name', v => str(v, 'name', { max: 120, req: true }), ''),
    perPortion: has(raw, 'perPortion') ? cleanPortion(raw.perPortion) : cur ? cur.perPortion : cleanPortion({}),
    portionWeight: pick('portionWeight', v => numv(v, 'portionWeight', { max: 1e5, gt: 0 }), null),
    location: pick('location', v => oneOf(v, 'location', LOCATIONS, 'fridge'), 'fridge'),
    madeOn: pick('madeOn', v => date(v, 'madeOn', { req: false }), null),
    expires: pick('expires', v => date(v, 'expires', { req: false }), null),
    notes: pick('notes', v => str(v, 'notes', { max: 500 }), '')
  };
  if (!p.name) throw bad('name is required');
  if (cur) {
    db.prepare(`UPDATE prepared SET recipe_id=?, name=?, portions_total=?, portions_left=?, per_portion=?, portion_weight=?, location=?, made_on=?, expires=?, notes=? WHERE id=?`)
      .run(p.recipeId, p.name, p.total, p.left, j(p.perPortion), p.portionWeight, p.location, p.madeOn, p.expires, p.notes, cur.id);
    return mustPrepared(db, cur.id);
  }
  const nid = newId('b');
  db.prepare(`INSERT INTO prepared (id, recipe_id, name, portions_total, portions_left, per_portion, portion_weight, location, made_on, expires, notes, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(nid, p.recipeId, p.name, p.total, p.left, j(p.perPortion), p.portionWeight, p.location, p.madeOn, p.expires, p.notes, now);
  return mustPrepared(db, nid);
}

export function adjustPrepared(db, args, now) {
  const pid = idv(args.id);
  mustPrepared(db, pid);
  const delta = numv(args.delta, 'delta', { min: -1000, max: 1000, req: true });
  const reason = oneOf(args.reason, 'reason', ['consume', 'discard', 'adjust']);
  if (delta > 0 && reason !== 'adjust') throw bad(`${reason} takes portions out: use a negative delta`);
  tx(db, () => {
    const applied = bumpPrepared(db, pid, delta);
    if (applied !== 0) recordEvent(db, { kind: reason, preparedId: pid, delta: applied, unit: 'portion' }, now);
  });
  return mustPrepared(db, pid);
}

export function deletePrepared(db, args) {
  const pid = idv(args.id);
  mustPrepared(db, pid);
  db.prepare('DELETE FROM prepared WHERE id = ?').run(pid);
  return { ok: true };
}
