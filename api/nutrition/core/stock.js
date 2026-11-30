/* Pantry arithmetic: what to take out of which batch, and what a meal plan needs from the shop.
 *
 * Stock is allowed to be vague. A pantry row with `quantity: null` is tracked only as
 * ok / low / out: it is never deducted by amount, and the shopping list says "you may have
 * this" rather than pretending to know. Rows with a quantity are deducted oldest-expiry first. */
import { amountOf, num, round } from './nutrients.js';

export const LOCATIONS = Object.freeze(['fridge', 'freezer', 'cupboard', 'supplements', 'other']);
export const STOCK_UNITS = Object.freeze(['g', 'ml', 'kg', 'l', 'serving', 'package', 'item']);

/** g or ml (the food's basis) in one of this pantry row's units, or null when it cannot be known. */
export function basePerUnit(unit, food) {
  try { return amountOf({ quantity: 1, unit: unit === 'item' ? 'serving' : unit }, food).amount; }
  catch { return null; }
}

const day = s => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
// Expiring soonest first, no date last; an opened pack before a sealed one; then oldest bought.
const fifo = (a, b) => (day(a.expires) || '9999').localeCompare(day(b.expires) || '9999')
  || (b.opened ? 1 : 0) - (a.opened ? 1 : 0)
  || (day(a.purchased) || '9999').localeCompare(day(b.purchased) || '9999')
  || (a.createdAt || 0) - (b.createdAt || 0);

/**
 * Which batches `amount` g/ml of `food` comes out of.
 * Returns { deductions: [{ pantryId, delta, unit }], shortfall, untracked } where delta is
 * negative, in the batch's own unit. `shortfall` is what the tracked batches could not cover.
 */
export function planDeductions(food, batches, amount) {
  let left = num(amount) ?? 0;
  const deductions = [];
  const tracked = (batches || []).filter(b => b.foodId === food.id && b.quantity != null && b.quantity > 0 && b.state !== 'out').sort(fifo);
  for (const b of tracked) {
    if (left <= 1e-9) break;
    const per = basePerUnit(b.unit, food);
    if (!per) continue;
    const take = Math.min(left, b.quantity * per);
    deductions.push({ pantryId: b.id, delta: -round(take / per, 3), unit: b.unit });
    left -= take;
  }
  return {
    deductions,
    shortfall: round(Math.max(0, left), 1),
    untracked: (batches || []).some(b => b.foodId === food.id && b.quantity == null && b.state !== 'out')
  };
}

/** How much of `food` the pantry holds in g/ml (tracked rows, not expired), and whether untracked rows exist. */
export function onHand(food, batches, today = null) {
  let have = 0, untracked = null;
  for (const b of batches || []) {
    if (b.foodId !== food.id || b.state === 'out') continue;
    if (today && day(b.expires) && b.expires < today) continue;
    if (b.quantity == null) { untracked = untracked === 'ok' ? 'ok' : b.state || 'ok'; continue; }
    const per = basePerUnit(b.unit, food);
    if (per) have += b.quantity * per;
  }
  return { have: round(have, 1), untracked };
}

/**
 * One stock line, for a food and the deductions made (or proposed) from its pantry rows: what the
 * person reads ("Chicken breast fillets: 500 g"). amount is g/ml (the food's basis), null when a
 * row's unit has no known size.
 */
export function stockLine(food, deductions) {
  let amount = 0, known = deductions.length > 0;
  for (const d of deductions) {
    const per = basePerUnit(d.unit, food);
    if (per == null) known = false; else amount += Math.abs(d.delta) * per;
  }
  return { foodId: food.id, name: food.name, basis: food.basis, amount: known ? round(amount, 1) : null };
}

/** Low stock: below its minimum level, or marked low/out. Expiring: within `days` of today. */
export function stockAlerts(batches, foodsById, today, days = 3) {
  const soon = new Date(today + 'T12:00:00Z'); soon.setUTCDate(soon.getUTCDate() + days);
  const soonISO = soon.toISOString().slice(0, 10);
  const low = [], expiring = [], expired = [];
  for (const b of batches || []) {
    const food = foodsById[b.foodId];
    if (!food) continue;
    if (b.state === 'low' || b.state === 'out' || (b.minLevel != null && b.quantity != null && b.quantity <= b.minLevel)) low.push(b);
    if (day(b.expires) && b.state !== 'out') (b.expires < today ? expired : b.expires <= soonISO ? expiring : []).push(b);
  }
  return { low, expiring, expired };
}

/**
 * What a set of planned meals needs, ingredient by ingredient, in g/ml.
 *   entries: plan rows { recipeId?, foodId?, preparedId?, leftover?, quantity, unit, servingId? }
 *     a recipe row's quantity is servings to eat (unit 'serving');
 *     prepared portions and leftovers need nothing: they are already cooked.
 * Returns { needs: Map(foodId -> amount), problems: [{ name, error }] }.
 */
export function needsFromPlan(entries, recipesById, foodsById) {
  const needs = new Map(), problems = [];
  const add = (foodId, amount) => needs.set(foodId, (needs.get(foodId) || 0) + amount);
  for (const e of entries || []) {
    if (e.preparedId || e.leftover) continue;
    if (e.recipeId) {
      const r = recipesById[e.recipeId];
      if (!r) { problems.push({ name: e.recipeId, error: 'recipe not found' }); continue; }
      const f = (num(e.quantity) || 1) / (num(r.servings) || 1);
      for (const item of r.items || []) {
        const food = foodsById[item.foodId];
        if (!food) { problems.push({ name: r.name, error: 'an ingredient is no longer saved' }); continue; }
        try { add(food.id, amountOf(item, food).amount * f); }
        catch (err) { problems.push({ name: `${r.name}: ${food.name}`, error: err.message }); }
      }
    } else if (e.foodId) {
      const food = foodsById[e.foodId];
      if (!food) { problems.push({ name: e.foodId, error: 'food not found' }); continue; }
      try { add(food.id, amountOf(e, food).amount); }
      catch (err) { problems.push({ name: food.name, error: err.message }); }
    }
  }
  return { needs, problems };
}

/**
 * The shopping list for `needs`, less what the pantry already holds, rounded up to whole packs.
 * Returns { items, covered } where covered lists what the pantry already has enough of.
 */
export function shoppingFor(needs, foodsById, batches, today = null) {
  const items = [], covered = [];
  for (const [foodId, need] of needs) {
    const food = foodsById[foodId];
    if (!food) continue;
    const { have, untracked } = onHand(food, batches, today);
    const toBuy = round(Math.max(0, need - have), 1);
    const unit = food.basis === 'ml' ? 'ml' : 'g';
    const base = { foodId, name: food.name, brand: food.brand || '', category: food.category || '', retailer: food.retailer || '', need: round(need, 1), have, unit };
    if (toBuy <= 0) { covered.push(base); continue; }
    const size = num(food.packageSize);
    const packs = size ? Math.ceil(toBuy / size - 1e-9) : null;
    const price = num(food.price);
    items.push({
      ...base, toBuy, packs, packageSize: size,
      estPrice: packs != null && price != null ? round(packs * price, 2) : null,
      // Stock kept only as "ok": it may well be there, so it is listed, unticked, with a note.
      maybeHave: untracked === 'ok'
    });
  }
  items.sort((a, b) => (a.retailer || '~').localeCompare(b.retailer || '~') || (a.category || '~').localeCompare(b.category || '~') || a.name.localeCompare(b.name));
  return { items, covered };
}
