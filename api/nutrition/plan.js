/* The meal plan: what is meant to be eaten when. A plan row never changes the diary until it is
 * logged (plan.log), and logging leaves the row where it is, only marking it as logged. */
import { UNITS, foodTotals, sum, times } from './core/nutrients.js';
import { portionTotals, recipeNutrition } from './core/recipe.js';
import { tx } from './db.js';
import { bad, notFound, conflict, plain, str, numv, bool, oneOf, id as idv, date as dateOk, meal as mealOk, newId, dateRange, addDays, daysBetween } from './common.js';
import { loadFoods, foodsMap } from './foods.js';
import { loadRecipes } from './recipes.js';
import { loadPrepared } from './pantry.js';
import { addToDiary } from './diary.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export const PLAN_UNITS = [...UNITS, 'portion'];

export const planFrom = r => ({
  id: r.id, date: r.date, meal: r.meal, recipeId: r.recipe_id, foodId: r.food_id, preparedId: r.prepared_id,
  quantity: r.quantity, unit: r.unit, servingId: r.serving_id, leftover: !!r.leftover, note: r.note,
  loggedGroup: r.logged_group, position: r.position
});

/** What a plan row needs to be described: every food, recipe and prepared batch of the profile. */
export function planEnv(db) {
  const foodsById = foodsMap(loadFoods(db));
  return {
    foodsById,
    recipesById: Object.fromEntries(loadRecipes(db).map(r => [r.id, r])),
    preparedById: Object.fromEntries(loadPrepared(db).map(p => [p.id, p]))
  };
}

/** The row with its name and totals, computed on read (null totals when something is missing). */
export function describePlan(entry, env) {
  let name = '', totals = null;
  try {
    if (entry.recipeId) {
      const r = env.recipesById[entry.recipeId];
      name = r?.name || '';
      if (r) totals = portionTotals(recipeNutrition(r, env.foodsById), r, { servings: entry.quantity }).totals;
    } else if (entry.foodId) {
      const f = env.foodsById[entry.foodId];
      name = f?.name || '';
      if (f) totals = foodTotals(f, entry).totals;
    } else if (entry.preparedId) {
      const p = env.preparedById[entry.preparedId];
      name = p?.name || '';
      if (p) totals = times(p.perPortion, entry.unit === 'g' && p.portionWeight ? entry.quantity / p.portionWeight : entry.quantity);
    }
  } catch { totals = null; }
  return { ...entry, name, totals };
}

const mustPlan = (db, pid) => {
  const r = db.prepare('SELECT * FROM plan WHERE id = ?').get(pid);
  if (!r) throw notFound('That planned meal');
  return r;
};
const one = (db, pid) => describePlan(planFrom(mustPlan(db, pid)), planEnv(db));

export function planRange(db, args) {
  const from = dateOk(args.from, 'from'), to = dateOk(args.to, 'to');
  const days = dateRange(from, to);
  const env = planEnv(db);
  const entries = db.prepare('SELECT * FROM plan WHERE date BETWEEN ? AND ? ORDER BY date, position, rowid').all(from, to).map(r => describePlan(planFrom(r), env));
  const zero = { kcal: 0, protein: 0, carbs: 0, fat: 0, satFat: 0, fibre: 0, sugars: 0, salt: 0, incomplete: [] };
  return {
    entries,
    days: days.map(d => {
      const list = entries.filter(e => e.date === d && e.totals).map(e => e.totals);
      return { date: d, totals: list.length ? sum(list) : zero };
    })
  };
}

/** Validate a plan row from a client (or the AI): returns the columns to store. */
export function cleanPlanEntry(db, raw, cur, env = planEnv(db)) {
  const e = plain(raw, 'entry');
  const pick = (k, parse, fallback) => (has(e, k) ? parse(e[k]) : cur ? cur[k] : fallback);
  const targets = ['recipeId', 'foodId', 'preparedId'].filter(k => (has(e, k) ? e[k] != null : cur ? cur[k] != null : false));
  const given = ['recipeId', 'foodId', 'preparedId'].filter(k => has(e, k) && e[k] != null);
  // Changing what the row points at replaces the old target.
  const keys = given.length ? given : targets;
  if (keys.length !== 1) throw bad('a planned meal needs exactly one of recipeId, foodId or preparedId');
  const key = keys[0];
  const target = has(e, key) && e[key] != null ? idv(e[key], key) : cur[key];
  if (key === 'recipeId' && !env.recipesById[target]) throw notFound('That recipe');
  if (key === 'foodId' && !env.foodsById[target]) throw notFound('That food');
  if (key === 'preparedId' && !env.preparedById[target]) throw notFound('That prepared batch');
  const defUnit = key === 'recipeId' ? 'serving' : key === 'preparedId' ? 'portion' : env.foodsById[target].basis;
  const unit = pick('unit', v => oneOf(v, 'unit', PLAN_UNITS, defUnit), defUnit);
  if (key === 'recipeId' && unit !== 'serving') throw bad('a recipe is planned in servings');
  if (key === 'preparedId' && !['portion', 'g'].includes(unit)) throw bad('a prepared batch is planned in portions or grams');
  if (key === 'foodId' && unit === 'portion') throw bad('a food is planned in grams, servings or packs');
  const out = {
    recipeId: null, foodId: null, preparedId: null, [key]: target,
    date: pick('date', v => dateOk(v, 'date'), null),
    meal: pick('meal', v => mealOk(v, 'meal'), null),
    quantity: pick('quantity', v => numv(v, 'quantity', { max: 1e6, gt: 0 }) ?? 1, 1),
    unit, servingId: pick('servingId', v => idv(v, 'servingId', { req: false }), null),
    leftover: pick('leftover', v => bool(v, 'leftover'), false),
    note: pick('note', v => str(v, 'note', { max: 500 }), ''),
    position: pick('position', v => numv(v, 'position', { max: 10000, int: true }) ?? 0, 0)
  };
  if (!out.date) throw bad('date is required');
  if (!out.meal) throw bad('meal is required');
  return out;
}

const insertPlan = (db, p) => {
  const pid = newId('m');
  db.prepare(`INSERT INTO plan (id, date, meal, recipe_id, food_id, prepared_id, quantity, unit, serving_id, leftover, note, logged_group, position)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,?)`).run(pid, p.date, p.meal, p.recipeId, p.foodId, p.preparedId, p.quantity, p.unit, p.servingId, p.leftover ? 1 : 0, p.note, p.position);
  return pid;
};

export function savePlan(db, args) {
  const raw = plain(args.entry, 'entry');
  const pid = idv(raw.id, 'entry.id', { req: false });
  const cur = pid ? planFrom(mustPlan(db, pid)) : null;
  const p = cleanPlanEntry(db, raw, cur);
  if (!cur) {
    if (!has(raw, 'position')) p.position = db.prepare('SELECT COUNT(*) AS n FROM plan WHERE date = ? AND meal = ?').get(p.date, p.meal).n;
    return one(db, insertPlan(db, p));
  }
  db.prepare(`UPDATE plan SET date=?, meal=?, recipe_id=?, food_id=?, prepared_id=?, quantity=?, unit=?, serving_id=?, leftover=?, note=?, position=? WHERE id=?`)
    .run(p.date, p.meal, p.recipeId, p.foodId, p.preparedId, p.quantity, p.unit, p.servingId, p.leftover ? 1 : 0, p.note, p.position, pid);
  return one(db, pid);
}

export function deletePlan(db, args) {
  mustPlan(db, idv(args.id));
  db.prepare('DELETE FROM plan WHERE id = ?').run(args.id);
  return { ok: true };
}

export function movePlan(db, args) {
  const pid = idv(args.id);
  mustPlan(db, pid);
  const d = dateOk(args.date), m = mealOk(args.meal);
  db.prepare('UPDATE plan SET date = ?, meal = ?, position = (SELECT COUNT(*) FROM plan WHERE date = ? AND meal = ?) WHERE id = ?').run(d, m, d, m, pid);
  return one(db, pid);
}

export function copyPlan(db, args) {
  const from = dateOk(args.from, 'from'), to = dateOk(args.to, 'to'), toStart = dateOk(args.toStart, 'toStart');
  dateRange(from, to);
  const shift = daysBetween(from, toStart);
  const rows = db.prepare('SELECT * FROM plan WHERE date BETWEEN ? AND ? ORDER BY date, position, rowid').all(from, to);
  if (rows.length > 500) throw bad('that range has too many planned meals to copy at once');
  const ids = tx(db, () => rows.map(r => {
    const p = planFrom(r);
    return insertPlan(db, { ...p, date: addDays(p.date, shift) });
  }));
  const env = planEnv(db);
  return ids.map(pid => describePlan(planFrom(mustPlan(db, pid)), env));
}

/** Log a planned meal in the diary. The row stays; it only learns which group it became. */
export function logPlan(db, args, now) {
  const pid = idv(args.id);
  const p = planFrom(mustPlan(db, pid));
  if (p.loggedGroup && db.prepare('SELECT 1 FROM diary WHERE group_id = ? LIMIT 1').get(p.loggedGroup)) {
    throw conflict('this meal is already logged: delete it from the diary first if you want to log it again');
  }
  const item = p.recipeId ? { recipeId: p.recipeId, servings: p.quantity }
    : p.preparedId ? (p.unit === 'g' ? { preparedId: p.preparedId, grams: p.quantity } : { preparedId: p.preparedId, portions: p.quantity })
      : { foodId: p.foodId, quantity: p.quantity, unit: p.unit, ...(p.servingId ? { servingId: p.servingId } : {}) };
  const out = tx(db, () => {
    const r = addToDiary(db, { date: p.date, meal: p.meal, items: [item], source: 'plan', stock: args.stock }, now);
    db.prepare('UPDATE plan SET logged_group = ? WHERE id = ?').run(r.groupId, pid);
    return r;
  });
  return out;
}
