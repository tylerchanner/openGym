/* The AI operations. The model only PROPOSES (ids, quantities, units). Everything here checks
 * that each id exists in this profile, resolves names to ids, and gets every number from the core
 * functions through diary.js resolveLine / recipeNutrition. Nothing is written by these ops: the
 * app confirms a proposal and then calls diary.add, recipes.save, plan.save or foods.save. */
import { LOG_SCHEMA, LABELS_SCHEMA, MEAL_PHOTO_SCHEMA, RECIPE_SCHEMA, PLAN_SCHEMA } from './core/ai-schemas.js';
import { cleanPer100, num, round } from './core/nutrients.js';
import { normalizeLabel } from './core/label.js';
import { recipeNutrition } from './core/recipe.js';
import { fold, score, search, shortlist } from './core/match.js';
import { targetsFor } from './core/analytics.js';
import { section, BASE_SYSTEM } from './ai.js';
import { bad, NutritionError, str, arr, date as dateOk, meal as mealOk, addDays, dateRange, unj } from './common.js';
import { decodeImage, loadFoods, foodsMap } from './foods.js';
import { loadRecipes, withNutrition } from './recipes.js';
import { cleanLogItem, resolveLine } from './diary.js';
import { cleanPlanEntry, describePlan, planEnv } from './plan.js';
import { getSettings } from './settings.js';
import { labelDraft } from './draft.js';

const cand = f => ({ id: f.id, name: f.name, brand: f.brand || '' });
const foodLine = f => ({ id: f.id, name: f.name, brand: f.brand || undefined, aliases: f.aliases.length ? f.aliases : undefined, servings: f.servings.length ? f.servings.map(s => s.name) : undefined });
const lines = list => list.map(x => JSON.stringify(x)).join('\n');
const pos = n => (num(n) != null && n > 0 ? n : null);
const images = list => list.map(i => ({ mime: i.mime, b64: i.bytes.toString('base64') }));

export const aiStatus = ctx => ctx.ai.status(ctx.uid, ctx.db, ctx.now);

/** Recipes worth showing for these words: the best matches, topped up with the newest. */
function recipeShortlist(recipes, text, limit = 20) {
  const live = recipes.filter(r => !r.archived);
  const asFood = r => ({ name: r.name, brand: '', category: '', aliases: r.tags });
  const hit = live.map(r => ({ r, s: score(asFood(r), text) })).filter(x => x.s >= 0.45).sort((a, b) => b.s - a.s).map(x => x.r);
  const rest = live.filter(r => !hit.includes(r)).sort((a, b) => b.updatedAt - a.updatedAt);
  return [...hit, ...rest].slice(0, limit);
}

/* ---------- ai.log ---------- */

const QUESTION_NEEDS = 'How much did you have?';

/** One thing the model said, checked against this profile's own data. */
function resolveSaid(ctx, it, d) {
  const said = (it.said || '').slice(0, 120);
  const out = { said, status: 'unmatched', item: null, name: said, portionLabel: '', totals: null, candidates: [], verified: false };
  const near = () => shortlist(d.foods, said, 5).map(cand);
  let food = null, recipe = null;
  if (it.recipeId && d.recipesById[it.recipeId] && !d.recipesById[it.recipeId].archived) recipe = d.recipesById[it.recipeId];
  else if (it.foodId && d.foodsById[it.foodId] && !d.foodsById[it.foodId].archived) food = d.foodsById[it.foodId];
  else return { ...out, candidates: near() };

  out.name = (recipe || food).name;
  out.verified = recipe ? true : food.verified;
  if (food && fold(said)) {
    const s = score(food, said);
    if (s < 0.5) { const c = near(); return { ...out, status: c.length ? 'ambiguous' : 'unmatched', candidates: c, verified: false }; }
    const rivals = d.foods.filter(f => !f.archived && f.id !== food.id && score(f, said) >= Math.max(0.5, s - 0.02) && !(food.favourite && !f.favourite));
    if (rivals.length) return { ...out, status: 'ambiguous', candidates: [food, ...rivals.slice(0, 4)].map(cand) };
  }
  const needs = () => ({ ...out, status: 'needs-quantity', candidates: [cand(food || { id: recipe.id, name: recipe.name })] });
  const q = pos(it.quantity);
  if (q == null) return needs();
  let item;
  if (recipe) {
    item = it.unit === 'g' ? { recipeId: recipe.id, grams: q } : { recipeId: recipe.id, servings: q };
  } else {
    let unit = it.unit === 'portion' ? 'serving' : it.unit;
    if (!unit) unit = it.servingName || food.servings.length ? 'serving' : null;
    if (!unit) return needs();
    item = { foodId: food.id, quantity: q, unit };
    if (unit === 'serving') {
      const want = fold(it.servingName || '');
      const sv = want ? food.servings.find(s => fold(s.name) === want) || food.servings.find(s => fold(s.name).includes(want) || want.includes(fold(s.name))) : food.servings[0];
      if (!sv) return needs();
      item.servingId = sv.id;
    }
  }
  try {
    const line = resolveLine(ctx.db, cleanLogItem(item), d.foodsById);
    return { ...out, status: 'ok', item: cleanLogItem(item), name: line.name, portionLabel: line.portionLabel, totals: line.totals };
  } catch (e) {
    if (e instanceof NutritionError) return needs();
    throw e;
  }
}

/** A past meal as proposal items ("the same lunch as yesterday"): the amounts eaten, at today's food values. */
function repeatItems(ctx, date0, mealId, d) {
  const rows = ctx.db.prepare(`SELECT * FROM diary WHERE date = ? ${mealId ? 'AND meal = ?' : ''} ORDER BY created_at, rowid`).all(...(mealId ? [date0, mealId] : [date0]));
  const out = [];
  for (const r of rows) {
    const totals = unj(r.totals, {});
    let raw = null;
    if (r.food_id && d.foodsById[r.food_id] && r.amount) raw = { foodId: r.food_id, quantity: r.amount, unit: d.foodsById[r.food_id].basis };
    else if (r.recipe_id && d.recipesById[r.recipe_id]) raw = r.unit === 'g' ? { recipeId: r.recipe_id, grams: r.quantity } : { recipeId: r.recipe_id, servings: r.quantity };
    else if (totals.kcal != null) raw = { quick: { name: r.name, kcal: totals.kcal, protein: totals.protein ?? undefined, carbs: totals.carbs ?? undefined, fat: totals.fat ?? undefined } };
    if (!raw) continue;
    try {
      const item = cleanLogItem(raw);
      const line = resolveLine(ctx.db, item, d.foodsById);
      out.push({ said: r.name, status: 'ok', item, name: line.name, portionLabel: line.portionLabel, totals: line.totals, candidates: [], verified: raw.foodId ? d.foodsById[raw.foodId].verified : !!raw.recipeId });
    } catch (e) { if (!(e instanceof NutritionError)) throw e; }
  }
  return out;
}

export async function aiLog(ctx, args) {
  const text = str(args.text, 'text', { max: 1000, req: true });
  const day = dateOk(args.date);
  const mealHint = mealOk(args.meal, 'meal', { req: false });
  const foods = loadFoods(ctx.db), foodsById = foodsMap(foods);
  const recipes = loadRecipes(ctx.db), recipesById = Object.fromEntries(recipes.map(r => [r.id, r]));
  const d = { foods, foodsById, recipes, recipesById };
  const short = shortlist(foods, text, 30);
  const recent = ctx.db.prepare('SELECT name FROM diary WHERE date BETWEEN ? AND ? GROUP BY name ORDER BY MAX(created_at) DESC LIMIT 15').all(addDays(day, -7), day).map(r => r.name);
  const prompt = [
    `Today is ${day}.${mealHint ? ` The meal being logged is ${mealHint}.` : ''}`,
    'Turn what the user says they ate into items from their saved foods and recipes. For "the same as yesterday" style requests, fill `repeat` instead of items. Use `servingName` for things like "scoop" or "slice".',
    section('request', text),
    section('saved_foods', lines(short.map(foodLine))),
    section('saved_recipes', lines(recipeShortlist(recipes, text).map(r => ({ id: r.id, name: r.name })))),
    section('recent_meals', recent.join('\n'))
  ].join('\n\n');
  const a = await ctx.ai.json(ctx, { kind: 'log', schema: LOG_SCHEMA, prompt });

  const mealId = a.meal || mealHint || null;
  let proposal, repeat;
  if (a.repeat && !a.items.length) {
    const date0 = addDays(day, -a.repeat.daysAgo);
    const m = a.repeat.meal || mealId;
    proposal = repeatItems(ctx, date0, m, d);
    repeat = { date: date0, meal: m, count: proposal.length };
  } else {
    proposal = a.items.map(it => resolveSaid(ctx, it, d));
  }
  const settings = getSettings(ctx.db);
  const question = a.question || (proposal.some(p => p.status === 'needs-quantity') ? QUESTION_NEEDS : null);
  const instant = !!settings.ai.instantLog && !repeat && !question && proposal.length > 0 &&
    proposal.every((p, i) => p.status === 'ok' && (p.item.recipeId || (p.verified && p.item.foodId)) && (a.items[i]?.confidence ?? 0) >= 0.85);
  return { proposal, meal: mealId, question, ...(repeat ? { repeat } : {}), instant };
}

/* ---------- ai.label ---------- */

const MAX_IMAGES = 4;
function decodeAll(list, name) {
  const l = arr(list, name, MAX_IMAGES);
  if (!l.length) throw bad(`${name} needs at least one photo`);
  return l.map((u, i) => decodeImage(u, `photo ${i + 1}`));
}

function productDraft(p) {
  const input = { basis: p.basis, unit: p.unit, servingSize: p.servingSize, packageSize: p.packageSize, servingsPerPack: p.servingsPerPack, values: p.values };
  let label;
  try { label = normalizeLabel(input); }
  catch (e) {
    if (!(e instanceof RangeError)) throw e;
    label = { per100: cleanPer100({}), basis: p.unit === 'ml' ? 'ml' : 'g', servingSize: num(p.servingSize), packageSize: num(p.packageSize), estimated: [], missing: Object.keys(cleanPer100({})).filter(k => k !== 'micros'), warnings: [`The values could not be put on a per 100 basis: ${e.message}`] };
  }
  // A label that shows both columns is checked against itself.
  if (p.perServingValues && p.basis === 'per100' && num(p.servingSize)) {
    try {
      const other = normalizeLabel({ ...input, basis: 'perServing', values: p.perServingValues });
      const a = label.per100.kcal, b = other.per100.kcal;
      if (a != null && b != null && Math.abs(a - b) > Math.max(10, a * 0.15)) label.warnings = [...label.warnings, `The per-serving column gives ${Math.round(b)} kcal per 100, the per 100 column ${Math.round(a)}: check both`];
    } catch { /* the second column was unusable: nothing to compare */ }
  }
  const warnings = [...label.warnings];
  if (p.unreadable?.length) warnings.push(`Could not read: ${p.unreadable.join(', ')}`);
  if (p.notes) warnings.push(p.notes);
  return labelDraft({ name: p.name, brand: p.brand, barcode: p.barcode, servingName: p.servingName, ingredients: p.ingredients, kind: p.brand ? 'branded' : 'generic', source: 'label' }, { ...label, warnings });
}

export async function aiLabel(ctx, args) {
  const imgs = decodeAll(args.images, 'images');
  const hint = str(args.hint, 'hint', { max: 300 });
  const prompt = [
    'Read the nutrition information from the photo(s). Each product shown is one entry in `products`.',
    'Give the values exactly as printed and say which column they are from in `basis` (per100, perServing or perPackage). Use null for anything you cannot read: never guess a number.',
    hint ? section('hint', hint) : ''
  ].filter(Boolean).join('\n\n');
  const a = await ctx.ai.json(ctx, { kind: 'label', schema: LABELS_SCHEMA, prompt, images: images(imgs) });
  if (!a.products.length) throw new NutritionError(400, 'ai-failed', 'No product could be read from the photo. Try a clearer photo of the nutrition table.');
  return { products: a.products.map(productDraft) };
}

/* ---------- ai.meal ---------- */

export async function aiMeal(ctx, args) {
  const [img] = decodeAll([args.image], 'image');
  const text = str(args.text, 'text', { max: 500 });
  const foods = loadFoods(ctx.db), foodsById = foodsMap(foods);
  const short = text ? shortlist(foods, text, 20) : search(foods, '', { limit: 20 });
  const prompt = [
    'The photo shows a meal. List each item with an estimated weight in grams and typical nutrition per 100 g. If an item is one of the saved foods, give its id. Say how unsure you are in `confidence`.',
    text ? section('request', text) : '',
    section('saved_foods', lines(short.map(foodLine)))
  ].filter(Boolean).join('\n\n');
  const a = await ctx.ai.json(ctx, { kind: 'meal', schema: MEAL_PHOTO_SCHEMA, prompt, images: images([img]) });
  const items = [];
  for (const it of a.items) {
    const grams = pos(it.grams);
    if (grams == null) continue;
    const food = it.foodId && foodsById[it.foodId] && !foodsById[it.foodId].archived ? foodsById[it.foodId] : null;
    let per100;
    try { per100 = food ? food.per100 : cleanPer100(it.per100); } catch (e) { if (e instanceof RangeError) continue; throw e; }
    items.push({ name: food ? food.name : it.name, grams: round(grams, 0), per100, ...(food ? { foodId: food.id } : {}), confidence: it.confidence });
  }
  return { items, caveat: a.caveat || 'This is an estimate from a photo. Check the amounts and values before saving.', estimated: true };
}

/* ---------- ai.recipe ---------- */

export async function aiRecipe(ctx, args) {
  const text = str(args.text, 'text', { max: 4000, req: true });
  const foods = loadFoods(ctx.db), foodsById = foodsMap(foods);
  const short = shortlist(foods, text, 40);
  const prompt = [
    'Turn the recipe the user describes into a draft. Each ingredient is matched to a saved food by id where one fits (state "raw" or "cooked" for how it is weighed). Use null for the id when nothing fits.',
    section('request', text),
    section('saved_foods', lines(short.map(foodLine)))
  ].join('\n\n');
  const a = await ctx.ai.json(ctx, { kind: 'recipe', schema: RECIPE_SCHEMA, prompt });
  const items = [], unmatched = [];
  for (const ing of a.ingredients) {
    const food = ing.foodId && foodsById[ing.foodId] && !foodsById[ing.foodId].archived ? foodsById[ing.foodId] : null;
    const q = pos(ing.quantity);
    const plausible = food && (!fold(ing.said) || score(food, ing.said) >= 0.5);
    const unit = !food ? null : ing.unit === 'portion' ? 'serving' : ing.unit || food.basis;
    if (!plausible || q == null || (unit === 'serving' && !food.servings.length)) { unmatched.push({ said: ing.said, quantity: ing.quantity, unit: ing.unit === 'portion' ? 'serving' : ing.unit }); continue; }
    items.push({ id: null, foodId: food.id, quantity: q, unit, servingId: null, state: ing.state, note: ing.said.slice(0, 200), alternatives: [] });
  }
  const draft = {
    id: null, name: a.name, description: a.description || '', servings: a.servings, prepMin: a.prepMin, cookMin: a.cookMin,
    instructions: a.instructions || '', difficulty: null, tags: a.tags, storage: '', freezable: !!a.freezable, reheatable: !!a.reheatable,
    rating: null, notes: '', cookedWeight: null, photo: null, archived: false, items
  };
  return { draft: { ...draft, nutrition: recipeNutrition(draft, foodsById) }, unmatched };
}

/* ---------- ai.plan ---------- */

export async function aiPlan(ctx, args) {
  const from = dateOk(args.from, 'from'), to = dateOk(args.to, 'to');
  const days = dateRange(from, to, 14);
  const text = str(args.text, 'text', { max: 1000 });
  const settings = getSettings(ctx.db);
  const foods = loadFoods(ctx.db), foodsById = foodsMap(foods);
  const recipes = loadRecipes(ctx.db, { includeArchived: false }).sort((x, y) => (y.rating || 0) - (x.rating || 0) || y.updatedAt - x.updatedAt).slice(0, 50);
  const withN = recipes.map(r => withNutrition(r, foodsById));
  const short = text ? shortlist(foods, text, 20) : [];
  const t = targetsFor(settings.targets, 'rest');
  const prompt = [
    `Plan meals for these dates: ${days.join(', ')}. Use only these dates and only recipe ids and food ids from the lists. Each meal is a recipe (servings) or a saved food, and \`leftover\` is true when it is something cooked earlier.`,
    `Daily targets (calories and grams): ${JSON.stringify({ kcal: t.kcal ?? null, protein: t.protein ?? null, carbs: t.carbs ?? null, fat: t.fat ?? null })}`,
    section('preferences', JSON.stringify({ ...settings.preferences })),
    text ? section('request', text) : '',
    section('saved_recipes', lines(withN.map(r => ({ id: r.id, name: r.name, kcalPerServing: r.nutrition.perServing.kcal, proteinPerServing: r.nutrition.perServing.protein, minutes: (r.prepMin || 0) + (r.cookMin || 0) || null, tags: r.tags })))),
    short.length ? section('saved_foods', lines(short.map(foodLine))) : ''
  ].filter(Boolean).join('\n\n');
  const a = await ctx.ai.json(ctx, { kind: 'plan', schema: PLAN_SCHEMA, prompt });
  const env = planEnv(ctx.db);
  const entries = [];
  let dropped = 0;
  for (const day of a.days) {
    if (!days.includes(day.date)) { dropped += day.meals.length; continue; }
    for (const m of day.meals) {
      // A food is planned by its servings, so one without any cannot be placed from a "servings" answer.
      if (m.foodId && !m.recipeId && !env.foodsById[m.foodId]?.servings.length) { dropped++; continue; }
      try {
        const e = cleanPlanEntry(ctx.db, {
          date: day.date, meal: m.meal, leftover: !!m.leftover, quantity: pos(m.servings) ?? 1,
          ...(m.recipeId ? { recipeId: m.recipeId } : m.foodId ? { foodId: m.foodId, unit: 'serving' } : {})
        }, null, env);
        entries.push(describePlan({ id: null, ...e, servingId: null, loggedGroup: null }, env));
      } catch (err) { if (err instanceof NutritionError) dropped++; else throw err; }
      if (entries.length >= 100) break;
    }
  }
  const note = [a.note, dropped ? `${dropped} suggestion${dropped === 1 ? ' was' : 's were'} left out because they used a recipe, food or date that does not exist.` : ''].filter(Boolean).join(' ');
  return { entries, note };
}
