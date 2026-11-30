/* The food diary: logging, snapshots, copying, templates, and the stock that logging moves.
 *
 * A diary line is a SNAPSHOT of the food as it was logged (per100 and totals), so editing the
 * food later changes nothing in the past. diary.update recomputes only from the line itself. */
import { NUTRIENTS, UNITS, amountOf, foodTotals, remaining, round, scale, sum, times } from './core/nutrients.js';
import { portionTotals, recipeNutrition, scaleRecipe } from './core/recipe.js';
import { planDeductions, stockLine } from './core/stock.js';
import { targetsFor } from './core/analytics.js';
import { tx } from './db.js';
import { bad, notFound, conflict, plain, str, numv, oneOf, arr, id as idv, date as dateOk, meal as mealOk, newId, dateRange, unj, j, b } from './common.js';
import { loadFoods, foodsMap, mustFood, useFood, cleanClientPer100 } from './foods.js';
import { mustRecipe, applyPrepareDeductions, prepareNeeds } from './recipes.js';
import { loadPantry, mustPrepared, bumpPrepared, recordEvent, deductForEntry, restoreForEntry } from './pantry.js';
import { getSettings } from './settings.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export const ENTRY_SOURCES = ['manual', 'quick', 'ai', 'photo', 'plan', 'template', 'copy'];
const fmt = n => String(round(n, 2));

/* ---------- mapping ---------- */

const withIncomplete = t => ({ ...t, incomplete: [...new Set([...(t.incomplete || []), ...NUTRIENTS.filter(k => t[k] == null)])].sort((a, c) => NUTRIENTS.indexOf(a) - NUTRIENTS.indexOf(c)) });
export const entryFrom = r => ({
  id: r.id, date: r.date, meal: r.meal, groupId: r.group_id, foodId: r.food_id, recipeId: r.recipe_id, preparedId: r.prepared_id,
  name: r.name, brand: r.brand, quantity: r.quantity, unit: r.unit, servingId: r.serving_id, amount: r.amount, portionLabel: r.portion_label,
  per100: unj(r.per100, null), totals: withIncomplete(unj(r.totals, {})), estimated: !!r.estimated, source: r.source,
  createdAt: r.created_at, updatedAt: r.updated_at
});
const mustEntry = (db, eid) => {
  const r = db.prepare('SELECT * FROM diary WHERE id = ?').get(eid);
  if (!r) throw notFound('That diary entry');
  return r;
};
const entriesOfGroup = (db, gid) => db.prepare('SELECT * FROM diary WHERE group_id = ? ORDER BY created_at, rowid').all(gid).map(entryFrom);

/* ---------- what can be logged ---------- */

/** A LogItem checked and rebuilt from known keys only (docs/nutrition/API.md). */
export function cleanLogItem(raw, name = 'item') {
  plain(raw, name);
  const kinds = ['foodId', 'recipeId', 'preparedId', 'quick', 'estimate'].filter(k => raw[k] != null);
  if (kinds.length !== 1) throw bad(`${name} must name exactly one of foodId, recipeId, preparedId, quick or estimate`);
  switch (kinds[0]) {
    case 'foodId':
      return {
        foodId: idv(raw.foodId, `${name}.foodId`),
        quantity: numv(raw.quantity, `${name}.quantity`, { max: 1e6, gt: 0, req: true }),
        ...(raw.unit != null ? { unit: oneOf(raw.unit, `${name}.unit`, UNITS) } : {}),
        ...(raw.servingId != null ? { servingId: idv(raw.servingId, `${name}.servingId`) } : {})
      };
    case 'recipeId': case 'preparedId': {
      const key = kinds[0], measure = key === 'recipeId' ? 'servings' : 'portions';
      const out = { [key]: idv(raw[key], `${name}.${key}`) };
      if (raw.grams != null) out.grams = numv(raw.grams, `${name}.grams`, { max: 1e6, gt: 0 });
      else out[measure] = numv(raw[measure], `${name}.${measure}`, { max: 1e4, gt: 0, req: true });
      return out;
    }
    case 'quick': {
      const q = plain(raw.quick, `${name}.quick`);
      const out = { name: str(q.name, `${name}.quick.name`, { max: 120, req: true }), kcal: numv(q.kcal, `${name}.quick.kcal`, { max: 50000, req: true }) };
      for (const k of ['protein', 'carbs', 'fat']) out[k] = numv(q[k], `${name}.quick.${k}`, { max: 5000 });
      return { quick: out };
    }
    default: {
      const e = plain(raw.estimate, `${name}.estimate`);
      const per100 = cleanClientPer100(e.per100, `${name}.estimate.per100`);
      return { estimate: { name: str(e.name, `${name}.estimate.name`, { max: 120, req: true }), grams: numv(e.grams, `${name}.estimate.grams`, { max: 1e5, gt: 0, req: true }), per100 } };
    }
  }
}

function labelOf(unit, q, amount, food, servingName) {
  if (unit === 'serving') return `${fmt(q)} ${servingName || 'serving'}`;
  if (unit === 'package') return `${fmt(q)} pack`;
  return `${fmt(amount)} ${food?.basis === 'ml' || unit === 'ml' || unit === 'l' ? 'ml' : 'g'}`;
}

/** One LogItem as the diary line it will become, computed with the core functions. Writes nothing. */
export function resolveLine(db, item, foodsById) {
  if (item.foodId) {
    const food = foodsById[item.foodId] || mustFood(db, item.foodId);
    const unit = item.unit || food.basis;
    let r, one;
    try {
      r = foodTotals(food, { quantity: item.quantity, unit, servingId: item.servingId });
      one = amountOf({ quantity: 1, unit, servingId: item.servingId }, food).amount;
    } catch (e) { if (e instanceof RangeError) throw bad(`${food.name}: ${e.message}`); throw e; }
    const sv = unit === 'serving' ? (item.servingId ? food.servings.find(s => s.id === item.servingId) : food.servings[0]) : null;
    return {
      foodId: food.id, food, name: food.name, brand: food.brand, quantity: item.quantity, unit, servingId: sv?.id ?? null, amount: r.amount, unitAmount: one,
      portionLabel: labelOf(unit, item.quantity, r.amount, food, sv?.name), per100: food.per100, unitTotals: null, totals: r.totals, estimated: false, source: 'manual'
    };
  }
  if (item.recipeId) {
    const recipe = mustRecipe(db, item.recipeId);
    const n = recipeNutrition(recipe, foodsById);
    let p;
    try { p = portionTotals(n, recipe, item.grams != null ? { grams: item.grams } : { servings: item.servings }); }
    catch (e) { if (e instanceof RangeError) throw bad(`${recipe.name}: ${e.message}`); throw e; }
    const byWeight = item.grams != null;
    return {
      recipeId: recipe.id, recipe, servingsEaten: p.servings, name: recipe.name, brand: '', quantity: byWeight ? item.grams : item.servings, unit: byWeight ? 'g' : 'serving',
      amount: p.amount, unitAmount: byWeight ? 1 : (n.servingWeight ?? null), portionLabel: p.label,
      per100: byWeight ? (n.per100Cooked || null) : null,
      unitTotals: byWeight ? null : times(n.total, 1 / (recipe.servings || 1)), totals: p.totals, estimated: false, source: 'manual'
    };
  }
  if (item.preparedId) {
    const prep = mustPrepared(db, item.preparedId);
    let portions;
    if (item.grams != null) {
      if (!prep.portionWeight) throw bad(`${prep.name} has no portion weight, so log it by portions`);
      portions = item.grams / prep.portionWeight;
    } else portions = item.portions;
    const byWeight = item.grams != null;
    return {
      preparedId: prep.id, prepared: { portions }, name: prep.name, brand: '', quantity: byWeight ? item.grams : item.portions, unit: byWeight ? 'g' : 'portion',
      amount: byWeight ? item.grams : (prep.portionWeight ? round(prep.portionWeight * portions, 1) : null),
      unitAmount: byWeight ? 1 : prep.portionWeight, portionLabel: byWeight ? `${fmt(item.grams)} g` : `${fmt(portions)} portion${portions === 1 ? '' : 's'}`,
      per100: byWeight ? times(prep.perPortion, 100 / prep.portionWeight) : null,
      unitTotals: byWeight ? null : prep.perPortion, totals: times(prep.perPortion, portions), estimated: false, source: 'manual'
    };
  }
  if (item.quick) {
    const q = item.quick;
    const totals = Object.fromEntries(NUTRIENTS.map(k => [k, q[k] ?? null]));
    return { name: q.name, brand: '', quantity: 1, unit: 'serving', amount: null, unitAmount: null, portionLabel: '', per100: null, unitTotals: totals, totals, estimated: false, source: 'quick' };
  }
  const e = item.estimate;
  return {
    name: e.name, brand: '', quantity: e.grams, unit: 'g', amount: e.grams, unitAmount: 1, portionLabel: `${fmt(e.grams)} g`,
    per100: e.per100, unitTotals: null, totals: scale(e.per100, e.grams), estimated: true, source: 'photo'
  };
}

/** Log items. Everything is worked out first, then written in one transaction: a bad item in the
 *  list means nothing is logged. */
export function addToDiary(db, args, now) {
  const day = dateOk(args.date), mealId = mealOk(args.meal);
  const items = arr(args.items, 'items', 50).map((it, i) => cleanLogItem(it, `items[${i}]`));
  if (!items.length) throw bad('items is empty');
  const source = args.source == null ? null : oneOf(args.source, 'source', ENTRY_SOURCES);
  const mode = args.stock == null ? getSettings(db).stock.mode : oneOf(args.stock, 'stock', ['off', 'ask', 'auto']);
  const foodsById = foodsMap(loadFoods(db));
  const lines = items.map(it => resolveLine(db, it, foodsById));

  const groupId = newId('g');
  const result = { applied: [], proposed: [] };
  // One food's deductions for one entry: taken now ('auto') or proposed ('ask'). Lines carry the food's name and the g/ml.
  const stockFor = (eid, food, plan) => {
    if (!plan.deductions.length) return;
    if (mode === 'auto') result.applied.push(...deductForEntry(db, eid, plan.deductions, now).map(a => ({ diaryId: eid, ...a, ...stockLine(food, [a]) })));
    else result.proposed.push({ diaryId: eid, ...stockLine(food, plan.deductions), deductions: plan.deductions, shortfall: plan.shortfall, untracked: plan.untracked });
  };
  tx(db, () => {
    const ins = db.prepare(`INSERT INTO diary (id, date, meal, group_id, food_id, recipe_id, prepared_id, name, brand, quantity, unit, serving_id, amount, unit_amount,
      portion_label, per100, unit_totals, totals, estimated, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const l of lines) {
      const eid = newId('d');
      ins.run(eid, day, mealId, groupId, l.foodId ?? null, l.recipeId ?? null, l.preparedId ?? null, l.name, l.brand, l.quantity, l.unit, l.servingId ?? null, l.amount ?? null, l.unitAmount ?? null,
        l.portionLabel, l.per100 ? j(l.per100) : null, l.unitTotals ? j(l.unitTotals) : null, j(l.totals), b(l.estimated), source || l.source, now, now);
      if (l.foodId) {
        useFood(db, l.foodId, now);
        if (mode !== 'off') {
          const plan = planDeductions(l.food, loadPantry(db, foodsById), l.amount);
          stockFor(eid, l.food, plan);
        }
      } else if (l.recipeId && mode !== 'off') {
        // A recipe eaten without preparing a batch takes its share of the ingredients (a batch's portions never do).
        // While a cooked batch of it still has portions, the serving most likely came from that batch, whose
        // ingredients are already out of the pantry: taking them again would count them twice.
        const open = db.prepare('SELECT 1 FROM prepared WHERE recipe_id = ? AND portions_left > 0').get(l.recipeId);
        if (!open) for (const p of prepareNeeds(scaleRecipe(l.recipe, l.servingsEaten), foodsById, loadPantry(db, foodsById))) stockFor(eid, p.food, p);
      } else if (l.preparedId) {
        const left = db.prepare('SELECT portions_left FROM prepared WHERE id = ?').get(l.preparedId).portions_left;
        if (left + 1e-9 < l.prepared.portions) throw conflict(`only ${fmt(left)} portion${left === 1 ? '' : 's'} of ${l.name} left`);
        const took = bumpPrepared(db, l.preparedId, -l.prepared.portions);
        recordEvent(db, { kind: 'consume', preparedId: l.preparedId, diaryId: eid, delta: took, unit: 'portion' }, now);
      }
    }
  });
  return { groupId, entries: entriesOfGroup(db, groupId), stock: result };
}

/** Confirm stock changes the app proposed ('ask' mode), for a diary entry or a prepared batch. */
export function applyStock(db, args, now) {
  const deductions = arr(args.deductions, 'deductions', 50).map((d, i) => {
    plain(d, `deductions[${i}]`);
    const delta = numv(d.delta, `deductions[${i}].delta`, { min: -1e7, max: 1e7, req: true });
    if (!(delta < 0)) throw bad(`deductions[${i}].delta must be negative (it takes stock out)`);
    const pantryId = idv(d.pantryId, `deductions[${i}].pantryId`);
    const row = db.prepare('SELECT unit, quantity FROM pantry WHERE id = ?').get(pantryId);
    if (!row) throw notFound('That pantry item');
    if (row.quantity == null) throw bad('that pantry item is not counted by amount');
    return { pantryId, delta, unit: row.unit };
  });
  if (args.preparedId != null) return { applied: tx(db, () => applyPrepareDeductions(db, idv(args.preparedId, 'preparedId'), deductions, now)) };
  const diaryId = idv(args.diaryId, 'diaryId');
  mustEntry(db, diaryId);
  return { applied: tx(db, () => deductForEntry(db, diaryId, deductions, now)) };
}

/* ---------- reading ---------- */

export function diaryDay(db, args) {
  const day = dateOk(args.date);
  const dayType = args.dayType == null ? 'rest' : oneOf(args.dayType, 'dayType', ['rest', 'training']);
  const entries = db.prepare('SELECT * FROM diary WHERE date = ? ORDER BY created_at, rowid').all(day).map(entryFrom);
  const totals = sum(entries.map(e => e.totals));
  const byMeal = {};
  for (const m of new Set(entries.map(e => e.meal))) byMeal[m] = sum(entries.filter(e => e.meal === m).map(e => e.totals));
  const targets = targetsFor(getSettings(db).targets, dayType);
  return { date: day, entries, totals, byMeal, targets, remaining: remaining(targets, totals) };
}

const ZERO = () => ({ ...Object.fromEntries(NUTRIENTS.map(k => [k, 0])), incomplete: [] });
/** Per-day totals over a range, a row for every day. Also the base of analytics.days. */
export function diaryRange(db, from, to) {
  const days = dateRange(from, to);
  const by = new Map(days.map(d => [d, []]));
  for (const r of db.prepare('SELECT date, totals FROM diary WHERE date BETWEEN ? AND ?').all(from, to)) by.get(r.date)?.push(withIncomplete(unj(r.totals, {})));
  return days.map(d => ({ date: d, count: by.get(d).length, totals: by.get(d).length ? sum(by.get(d)) : ZERO() }));
}
export const rangeArgs = args => [dateOk(args.from, 'from'), dateOk(args.to, 'to')];

/* ---------- changing ---------- */

export function updateEntry(db, args, now) {
  const eid = idv(args.id);
  const r = mustEntry(db, eid);
  const quantity = numv(args.quantity, 'quantity', { max: 1e6, gt: 0 });
  const unit = args.unit == null ? null : oneOf(args.unit, 'unit', UNITS);
  const servingId = idv(args.servingId, 'servingId', { req: false });
  const mealId = mealOk(args.meal, 'meal', { req: false });
  const day = dateOk(args.date, 'date', { req: false });
  if (quantity == null && !unit && !servingId && !mealId && !day) throw bad('nothing to change');

  const set = { meal: mealId || r.meal, date: day || r.date };
  const prepEvent = db.prepare('SELECT * FROM stock_events WHERE diary_id = ? AND prepared_id IS NOT NULL').get(eid);
  const q = quantity ?? r.quantity;
  if (quantity != null || unit || servingId) {
    const per100 = unj(r.per100, null);
    if (prepEvent) {
      if ((unit && unit !== r.unit) || servingId) throw bad('change the amount of a prepared portion in the unit it was logged in');
      const ratio = q / r.quantity;
      const oldPortions = -prepEvent.delta, newPortions = round(oldPortions * ratio, 3);
      const diff = round(newPortions - oldPortions, 3);
      tx(db, () => {
        if (diff !== 0) {
          const left = db.prepare('SELECT portions_left FROM prepared WHERE id = ?').get(prepEvent.prepared_id);
          if (!left) throw conflict('that prepared batch is gone');
          if (diff > 0 && left.portions_left + 1e-9 < diff) throw conflict(`only ${fmt(left.portions_left)} portions left`);
          bumpPrepared(db, prepEvent.prepared_id, -diff);
          db.prepare('UPDATE stock_events SET delta = ? WHERE id = ?').run(-newPortions, prepEvent.id);
        }
      });
      Object.assign(set, { quantity: q, unit: r.unit, amount: r.amount == null ? null : round(r.amount * ratio, 2),
        totals: j(times(unj(r.totals, {}), ratio)), portion_label: r.unit === 'g' ? `${fmt(q)} g` : `${fmt(newPortions)} portion${newPortions === 1 ? '' : 's'}` });
    } else if (per100) {
      const newUnit = unit || r.unit;
      if (r.recipe_id && newUnit !== 'g') throw bad('a recipe logged by weight stays in grams');
      let unitAmount = r.unit_amount ?? 1, servingName = null, food = null, sid = r.serving_id ?? null;
      if (unit || servingId) {
        sid = null;
        if (['g', 'ml'].includes(newUnit)) unitAmount = 1;
        else if (['kg', 'l'].includes(newUnit)) unitAmount = 1000;
        else {
          food = r.food_id ? loadFoods(db).find(f => f.id === r.food_id) : null;
          if (!food) throw bad('that food is no longer saved, so the unit cannot change');
          try { unitAmount = amountOf({ quantity: 1, unit: newUnit, servingId }, food).amount; }
          catch (e) { if (e instanceof RangeError) throw bad(e.message); throw e; }
          const sv = newUnit === 'serving' ? (servingId ? food.servings.find(s => s.id === servingId) : food.servings[0]) : null;
          servingName = sv?.name ?? null;
          sid = sv?.id ?? null;
        }
      } else if (newUnit === 'serving' && r.food_id) {
        servingName = r.portion_label.replace(/^[\d.]+\s*/, '') || null;
      }
      const amount = round(q * unitAmount, 2);
      Object.assign(set, { quantity: q, unit: newUnit, serving_id: sid, amount, unit_amount: unitAmount, totals: j(scale(per100, amount)),
        portion_label: labelOf(newUnit, q, amount, { basis: r.portion_label.endsWith('ml') ? 'ml' : 'g' }, servingName) });
    } else {
      const ut = unj(r.unit_totals, null);
      if (!ut) throw bad('this entry cannot be recalculated');
      if ((unit && unit !== r.unit) || servingId) throw bad('this entry cannot change its unit');
      const amount = r.unit_amount ? round(q * r.unit_amount, 2) : null;
      Object.assign(set, { quantity: q, amount, totals: j(times(ut, q)),
        portion_label: r.recipe_id ? `${fmt(q)} serving${q === 1 ? '' : 's'}` : r.portion_label });
    }
  }
  const cols = Object.keys(set);
  db.prepare(`UPDATE diary SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...cols.map(c => set[c]), now, eid);
  return entryFrom(mustEntry(db, eid));
}

export function deleteEntries(db, args, now) {
  const rows = args.groupId != null
    ? db.prepare('SELECT id FROM diary WHERE group_id = ?').all(idv(args.groupId, 'groupId'))
    : db.prepare('SELECT id FROM diary WHERE id = ?').all(idv(args.id));
  if (!rows.length) throw notFound(args.groupId != null ? 'That group of entries' : 'That diary entry');
  let restored = 0;
  tx(db, () => {
    for (const r of rows) {
      restored += restoreForEntry(db, r.id, now);
      db.prepare('DELETE FROM diary WHERE id = ?').run(r.id);
    }
  });
  return { deleted: rows.length, restored };
}

export function copyEntries(db, args, now) {
  const fromDate = dateOk(args.fromDate, 'fromDate'), toDate = dateOk(args.toDate, 'toDate');
  const fromMeal = mealOk(args.fromMeal, 'fromMeal', { req: false }), toMeal = mealOk(args.toMeal, 'toMeal', { req: false });
  const rows = db.prepare(`SELECT * FROM diary WHERE date = ? ${fromMeal ? 'AND meal = ?' : ''} ORDER BY created_at, rowid`).all(...(fromMeal ? [fromDate, fromMeal] : [fromDate]));
  if (!rows.length) throw notFound('Anything logged on that day');
  const groupId = newId('g');
  tx(db, () => {
    const ins = db.prepare(`INSERT INTO diary (id, date, meal, group_id, food_id, recipe_id, prepared_id, name, brand, quantity, unit, serving_id, amount, unit_amount,
      portion_label, per100, unit_totals, totals, estimated, source, created_at, updated_at) VALUES (?,?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,'copy',?,?)`);
    for (const r of rows) {
      ins.run(newId('d'), toDate, toMeal || r.meal, groupId, r.food_id, r.recipe_id, r.name, r.brand, r.quantity, r.unit, r.serving_id, r.amount, r.unit_amount,
        r.portion_label, r.per100, r.unit_totals, r.totals, r.estimated, now, now);
    }
  });
  return { groupId, entries: entriesOfGroup(db, groupId) };
}

/* ---------- templates ---------- */

const templateFrom = r => ({ id: r.id, name: r.name, items: unj(r.items, []) });
export const listTemplates = db => db.prepare('SELECT * FROM templates ORDER BY name COLLATE NOCASE, id').all().map(templateFrom);
export function saveTemplate(db, args, now) {
  const t = plain(args.template, 'template');
  const tid = idv(t.id, 'template.id', { req: false });
  const name = str(t.name, 'template.name', { max: 120, req: true });
  const items = arr(t.items, 'template.items', 50).map((it, i) => cleanLogItem(it, `template.items[${i}]`));
  if (!items.length) throw bad('a template needs at least one item');
  if (tid) {
    if (!db.prepare('SELECT 1 FROM templates WHERE id = ?').get(tid)) throw notFound('That template');
    db.prepare('UPDATE templates SET name = ?, items = ? WHERE id = ?').run(name, j(items), tid);
    return templateFrom(db.prepare('SELECT * FROM templates WHERE id = ?').get(tid));
  }
  const nid = newId('t');
  db.prepare('INSERT INTO templates (id, name, items, created_at) VALUES (?,?,?,?)').run(nid, name, j(items), now);
  return templateFrom(db.prepare('SELECT * FROM templates WHERE id = ?').get(nid));
}
export function deleteTemplate(db, args) {
  const r = db.prepare('DELETE FROM templates WHERE id = ?').run(idv(args.id));
  if (!r.changes) throw notFound('That template');
  return { ok: true };
}
export function logTemplate(db, args, now) {
  const t = db.prepare('SELECT * FROM templates WHERE id = ?').get(idv(args.id));
  if (!t) throw notFound('That template');
  return addToDiary(db, { date: args.date, meal: args.meal, items: unj(t.items, []), source: 'template', stock: args.stock }, now);
}
