/* Recipe arithmetic: totals, per serving, per 100 g of the cooked batch, cost, scaling, portions.
 *
 * Ingredient amounts are what went into the pot, measured the way the linked food's values are
 * given. "Raw and cooked" is the food's business: 100 g of dry pasta is linked to the dry-pasta
 * food, 250 g of cooked rice to a cooked-rice food. `state` on the item records which form the
 * quantity was weighed in, so the recipe screen can say so and the AI can match the right food.
 *
 * Portions by weight need the finished batch weight (`cookedWeight`): water boils off and
 * pasta takes it up, so the raw total says nothing reliable about a 350 g bowl. */
import { amountOf, scale, sum, times, round, num, NUTRIENTS } from './nutrients.js';

/** Cost per g/ml of a food from its package price, or null. */
export function unitCost(food) {
  const price = num(food?.price), size = num(food?.packageSize);
  return price != null && size ? price / size : null;
}

/**
 * Everything a recipe adds up to.
 *   recipe: { servings, cookedWeight?, items: [{ foodId, quantity, unit, servingId?, state? }] }
 *   foodsById: { [id]: food }   (archived foods still count: the recipe still uses them)
 * Returns { total, perServing, per100Cooked, rawWeight, cost, costPerServing, lines, problems }.
 * A line that cannot be computed (unknown food, no serving) is left out of the totals and
 * listed in `problems`, so a half-entered recipe never silently claims to be complete.
 */
export function recipeNutrition(recipe, foodsById) {
  const servings = num(recipe?.servings) || 1;
  const lines = [], problems = [];
  let rawWeight = 0, cost = 0, costKnown = true;
  for (const item of recipe?.items || []) {
    const food = foodsById[item.foodId];
    if (!food) { problems.push({ foodId: item.foodId, error: 'food not found' }); costKnown = false; continue; }
    let amount;
    try { ({ amount } = amountOf(item, food)); }
    catch (e) { problems.push({ foodId: item.foodId, name: food.name, error: e.message }); costKnown = false; continue; }
    const totals = scale(food.per100, amount);
    const c = unitCost(food);
    if (c == null) costKnown = false; else cost += c * amount;
    rawWeight += amount;
    lines.push({ foodId: food.id, name: food.name, amount: round(amount, 1), totals, cost: c == null ? null : round(c * amount, 2) });
  }
  const total = sum(lines.map(l => l.totals));
  if (problems.length) total.incomplete = [...NUTRIENTS];
  const cooked = num(recipe?.cookedWeight);
  return {
    total,
    perServing: times(total, 1 / servings),
    per100Cooked: cooked ? times(total, 100 / cooked) : null,
    rawWeight: round(rawWeight, 1),
    cookedWeight: cooked,
    servingWeight: cooked ? round(cooked / servings, 1) : null,
    cost: costKnown && lines.length ? round(cost, 2) : null,
    costPerServing: costKnown && lines.length ? round(cost / servings, 2) : null,
    lines,
    problems
  };
}

/**
 * Totals for a portion of a recipe.
 *   { servings: 0.5 }  half a serving
 *   { grams: 350 }     350 g of the finished batch (needs cookedWeight)
 */
export function portionTotals(nutrition, recipe, portion) {
  if (portion?.grams != null) {
    const g = num(portion.grams);
    if (g == null || g <= 0) throw new RangeError('portion weight missing');
    if (!nutrition.cookedWeight) throw new RangeError('weigh the finished batch to log it by weight');
    return { totals: times(nutrition.total, g / nutrition.cookedWeight), amount: g, label: `${round(g, 0)} g`, servings: (g / nutrition.cookedWeight) * (num(recipe?.servings) || 1) };
  }
  const s = num(portion?.servings);
  if (s == null || s <= 0) throw new RangeError('number of servings missing');
  const servings = num(recipe?.servings) || 1;
  const amount = nutrition.cookedWeight ? round(nutrition.cookedWeight * s / servings, 1) : null;
  return { totals: times(nutrition.total, s / servings), amount, label: `${round(s, 2)} serving${s === 1 ? '' : 's'}`, servings: s };
}

/** The same recipe for a different number of servings: every ingredient and the batch weight scale. */
export function scaleRecipe(recipe, servings) {
  const to = num(servings);
  if (!to) throw new RangeError('servings missing');
  const f = to / (num(recipe.servings) || 1);
  return {
    ...recipe,
    servings: to,
    cookedWeight: num(recipe.cookedWeight) ? round(recipe.cookedWeight * f, 1) : recipe.cookedWeight ?? null,
    items: (recipe.items || []).map(i => ({ ...i, quantity: round(num(i.quantity) * f, 2) }))
  };
}

/** The per-100 values of the finished batch, for a prepared batch logged by weight. */
export function batchPer100(nutrition) {
  if (nutrition.per100Cooked) return nutrition.per100Cooked;
  return nutrition.rawWeight ? times(nutrition.total, 100 / nutrition.rawWeight) : null;
}
