/* Recipes, and preparing a batch of one. Every number comes from core/recipe.js. */
import { UNITS, amountOf } from './core/nutrients.js';
import { recipeNutrition, scaleRecipe } from './core/recipe.js';
import { planDeductions, stockLine } from './core/stock.js';
import { fold } from './core/match.js';
import { tx } from './db.js';
import { bad, notFound, conflict, plain, str, numv, bool, oneOf, arr, id as idv, date, newId, unj, j, b } from './common.js';
import { loadFoods, foodsMap } from './foods.js';
import { loadPantry, bumpPantry, recordEvent, mustPrepared } from './pantry.js';
import { LOCATIONS } from './core/stock.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export const itemFrom = r => ({
  id: r.id, foodId: r.food_id, quantity: r.quantity, unit: r.unit, servingId: r.serving_id,
  state: r.state, note: r.note, alternatives: unj(r.alternatives, [])
});
export const recipeFrom = (r, items) => ({
  id: r.id, name: r.name, description: r.description, servings: r.servings, prepMin: r.prep_min, cookMin: r.cook_min,
  instructions: r.instructions, difficulty: r.difficulty, tags: unj(r.tags, []), storage: r.storage,
  freezable: !!r.freezable, reheatable: !!r.reheatable, rating: r.rating, notes: r.notes, cookedWeight: r.cooked_weight,
  photo: r.photo, archived: !!r.archived, items, createdAt: r.created_at, updatedAt: r.updated_at
});

export function loadRecipes(db, { includeArchived = true } = {}) {
  const byRecipe = new Map();
  for (const i of db.prepare('SELECT * FROM recipe_items ORDER BY position, rowid').all()) {
    if (!byRecipe.has(i.recipe_id)) byRecipe.set(i.recipe_id, []);
    byRecipe.get(i.recipe_id).push(itemFrom(i));
  }
  const rows = db.prepare('SELECT * FROM recipes ORDER BY name COLLATE NOCASE, id').all();
  return rows.filter(r => includeArchived || !r.archived).map(r => recipeFrom(r, byRecipe.get(r.id) || []));
}
export function loadRecipe(db, rid) {
  const r = db.prepare('SELECT * FROM recipes WHERE id = ?').get(rid);
  if (!r) return null;
  return recipeFrom(r, db.prepare('SELECT * FROM recipe_items WHERE recipe_id = ? ORDER BY position, rowid').all(rid).map(itemFrom));
}
export function mustRecipe(db, rid) {
  const r = loadRecipe(db, rid);
  if (!r) throw notFound('That recipe');
  return r;
}
export const withNutrition = (recipe, foodsById) => ({ ...recipe, nutrition: recipeNutrition(recipe, foodsById) });

export function listRecipes(db, args) {
  const q = fold(str(args.q, 'q', { max: 200 }));
  const foodsById = foodsMap(loadFoods(db));
  let list = loadRecipes(db, { includeArchived: bool(args.includeArchived, 'includeArchived') });
  if (q) list = list.filter(r => fold([r.name, ...r.tags].join(' ')).includes(q));
  return list.map(r => withNutrition(r, foodsById));
}

export function getRecipe(db, args) {
  let r = mustRecipe(db, idv(args.id));
  const servings = numv(args.servings, 'servings', { max: 1000, gt: 0 });
  if (servings != null) r = scaleRecipe(r, servings);
  return withNutrition(r, foodsMap(loadFoods(db)));
}

function cleanItems(db, list, recipeId) {
  const seen = new Set();
  return arr(list, 'items', 60).map((raw, i) => {
    plain(raw, `items[${i}]`);
    const foodId = idv(raw.foodId, `items[${i}].foodId`);
    const food = db.prepare('SELECT id FROM foods WHERE id = ?').get(foodId);
    if (!food) throw notFound(`The food for ingredient ${i + 1}`);
    const unit = oneOf(raw.unit, `items[${i}].unit`, UNITS, 'g');
    const servingId = idv(raw.servingId, `items[${i}].servingId`, { req: false });
    if (servingId && !db.prepare('SELECT 1 FROM servings WHERE id = ? AND food_id = ?').get(servingId, foodId)) throw bad(`ingredient ${i + 1}: that serving does not belong to the food`);
    const iid = idv(raw.id, `items[${i}].id`, { req: false }) || newId('ri');
    if (seen.has(iid)) throw bad('two ingredients have the same id');
    seen.add(iid);
    const taken = db.prepare('SELECT recipe_id FROM recipe_items WHERE id = ?').get(iid);
    if (taken && taken.recipe_id !== recipeId) throw conflict('an ingredient id is already in use');
    const alternatives = arr(raw.alternatives, `items[${i}].alternatives`, 5).map((a, k) => idv(a, `items[${i}].alternatives[${k}]`));
    return {
      id: iid, foodId, unit, servingId,
      quantity: numv(raw.quantity, `items[${i}].quantity`, { max: 1e6, req: true }),
      state: oneOf(raw.state, `items[${i}].state`, ['raw', 'cooked'], 'raw'),
      note: str(raw.note, `items[${i}].note`, { max: 200 }), alternatives
    };
  });
}

export function saveRecipe(db, args, now) {
  const f = plain(args.recipe, 'recipe');
  const rid = idv(f.id, 'recipe.id', { req: false });
  const cur = rid ? mustRecipe(db, rid) : null;
  const pick = (k, parse, fallback) => (has(f, k) ? parse(f[k]) : cur ? cur[k] : fallback);
  const photo = has(f, 'photo') ? idv(f.photo, 'photo', { req: false }) : cur ? cur.photo : null;
  if (photo && !db.prepare('SELECT 1 FROM photos WHERE id = ?').get(photo)) throw bad('photo does not exist');
  const r = {
    name: pick('name', v => str(v, 'name', { max: 120, req: true }), ''),
    description: pick('description', v => str(v, 'description', { max: 2000 }), ''),
    servings: pick('servings', v => numv(v, 'servings', { max: 1000, gt: 0 }) ?? 1, 1),
    prepMin: pick('prepMin', v => numv(v, 'prepMin', { max: 100000 }), null),
    cookMin: pick('cookMin', v => numv(v, 'cookMin', { max: 100000 }), null),
    instructions: pick('instructions', v => str(v, 'instructions', { max: 20000 }), ''),
    difficulty: pick('difficulty', v => (v == null ? null : oneOf(v, 'difficulty', ['easy', 'medium', 'hard'])), null),
    tags: pick('tags', v => [...new Set(arr(v, 'tags', 20).map((t, i) => str(t, `tags[${i}]`, { max: 30, req: true })))], []),
    storage: pick('storage', v => str(v, 'storage', { max: 500 }), ''),
    freezable: pick('freezable', v => bool(v, 'freezable'), false),
    reheatable: pick('reheatable', v => bool(v, 'reheatable'), false),
    rating: pick('rating', v => numv(v, 'rating', { min: 1, max: 5, int: true }), null),
    notes: pick('notes', v => str(v, 'notes', { max: 2000 }), ''),
    cookedWeight: pick('cookedWeight', v => numv(v, 'cookedWeight', { max: 1e6, gt: 0 }), null),
    archived: pick('archived', v => bool(v, 'archived'), false)
  };
  if (!r.name) throw bad('name is required');
  const items = has(f, 'items') ? cleanItems(db, f.items, cur?.id) : cur ? cur.items : [];
  const nid = cur ? cur.id : newId('r');
  tx(db, () => {
    if (cur) {
      db.prepare(`UPDATE recipes SET name=?, description=?, servings=?, prep_min=?, cook_min=?, instructions=?, difficulty=?, tags=?, storage=?,
        freezable=?, reheatable=?, rating=?, notes=?, cooked_weight=?, photo=?, archived=?, updated_at=? WHERE id=?`)
        .run(r.name, r.description, r.servings, r.prepMin, r.cookMin, r.instructions, r.difficulty, j(r.tags), r.storage,
          b(r.freezable), b(r.reheatable), r.rating, r.notes, r.cookedWeight, photo, b(r.archived), now, nid);
      db.prepare('DELETE FROM recipe_items WHERE recipe_id = ?').run(nid);
    } else {
      db.prepare(`INSERT INTO recipes (id, name, description, servings, prep_min, cook_min, instructions, difficulty, tags, storage, freezable,
        reheatable, rating, notes, cooked_weight, photo, archived, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(nid, r.name, r.description, r.servings, r.prepMin, r.cookMin, r.instructions, r.difficulty, j(r.tags), r.storage,
          b(r.freezable), b(r.reheatable), r.rating, r.notes, r.cookedWeight, photo, b(r.archived), now, now);
    }
    const add = db.prepare('INSERT INTO recipe_items (id, recipe_id, food_id, quantity, unit, serving_id, state, note, alternatives, position) VALUES (?,?,?,?,?,?,?,?,?,?)');
    items.forEach((i, k) => add.run(i.id, nid, i.foodId, i.quantity, i.unit, i.servingId, i.state, i.note, j(i.alternatives), k));
  });
  return withNutrition(mustRecipe(db, nid), foodsMap(loadFoods(db)));
}

export function archiveRecipe(db, args, now) {
  const rid = idv(args.id);
  mustRecipe(db, rid);
  db.prepare('UPDATE recipes SET archived = ?, updated_at = ? WHERE id = ?').run(b(bool(args.archived, 'archived', true)), now, rid);
  return withNutrition(mustRecipe(db, rid), foodsMap(loadFoods(db)));
}

export function deleteRecipe(db, args) {
  const rid = idv(args.id);
  mustRecipe(db, rid);
  const used = db.prepare('SELECT 1 FROM diary WHERE recipe_id = ? UNION ALL SELECT 1 FROM plan WHERE recipe_id = ? LIMIT 1').get(rid, rid);
  if (used) throw conflict('this recipe has been logged or planned: archive it instead of deleting it');
  db.prepare('DELETE FROM recipes WHERE id = ?').run(rid);
  return { ok: true };
}

/** What making `scaled` takes out of which pantry rows: { plans: [{ food, amount, deductions, shortfall, untracked }] }. */
export function prepareNeeds(scaled, foodsById, pantry) {
  const need = new Map();
  for (const item of scaled.items) {
    const food = foodsById[item.foodId];
    if (!food) continue;
    try { need.set(food.id, (need.get(food.id) || 0) + amountOf(item, food).amount); } catch { /* the recipe lists it as a problem */ }
  }
  return [...need].map(([fid, amount]) => ({ food: foodsById[fid], amount, ...planDeductions(foodsById[fid], pantry, amount) }));
}

export function prepareRecipe(db, args, now, { stockMode, today }) {
  const recipe = mustRecipe(db, idv(args.id));
  const foodsById = foodsMap(loadFoods(db));
  const servings = numv(args.servings, 'servings', { max: 1000, gt: 0 }) ?? recipe.servings;
  const cookedWeight = numv(args.cookedWeight, 'cookedWeight', { max: 1e6, gt: 0 });
  const mode = args.stock == null ? stockMode : oneOf(args.stock, 'stock', ['off', 'ask', 'auto']);
  const location = oneOf(args.location, 'location', LOCATIONS, 'fridge');
  const expires = date(args.expires, 'expires', { req: false });
  const scaled = scaleRecipe(recipe, servings);
  if (cookedWeight != null) scaled.cookedWeight = cookedWeight;
  const nutrition = recipeNutrition(scaled, foodsById);
  const plans = mode === 'off' ? [] : prepareNeeds(scaled, foodsById, loadPantry(db, foodsById));

  const pid = newId('b');
  const stock = { applied: [], proposed: [], shortfall: [] };
  tx(db, () => {
    db.prepare(`INSERT INTO prepared (id, recipe_id, name, portions_total, portions_left, per_portion, portion_weight, location, made_on, expires, notes, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(pid, recipe.id, recipe.name, servings, servings, j(nutrition.perServing), nutrition.servingWeight, location, today, expires, '', now);
    for (const p of plans) {
      if (p.shortfall > 0 && !p.untracked) stock.shortfall.push({ foodId: p.food.id, name: p.food.name, short: p.shortfall, unit: p.food.basis });
      if (!p.deductions.length) continue;
      if (mode === 'ask') { stock.proposed.push({ preparedId: pid, ...stockLine(p.food, p.deductions), deductions: p.deductions, shortfall: p.shortfall }); continue; }
      for (const d of p.deductions) {
        const delta = bumpPantry(db, d.pantryId, d.delta, now);
        if (delta === 0) continue;
        recordEvent(db, { kind: 'prepare', pantryId: d.pantryId, preparedId: pid, delta, unit: d.unit }, now);
        stock.applied.push({ preparedId: pid, pantryId: d.pantryId, delta, unit: d.unit, ...stockLine(p.food, [{ delta, unit: d.unit }]) });
      }
    }
  });
  return { prepared: mustPrepared(db, pid), stock };
}

/** Confirm an 'ask' proposal made by recipes.prepare. Each (batch, pantry row) pair only once. */
export function applyPrepareDeductions(db, preparedId, deductions, now) {
  mustPrepared(db, preparedId);
  const applied = [];
  tx(db, () => {
    for (const d of deductions) {
      const taken = db.prepare("SELECT 1 FROM stock_events WHERE prepared_id = ? AND pantry_id = ? AND kind = 'prepare'").get(preparedId, d.pantryId);
      if (taken) continue;
      const delta = bumpPantry(db, d.pantryId, d.delta, now);
      if (delta === 0) continue;
      recordEvent(db, { kind: 'prepare', pantryId: d.pantryId, preparedId, delta, unit: d.unit }, now);
      applied.push({ pantryId: d.pantryId, delta, unit: d.unit });
    }
  });
  return applied;
}
