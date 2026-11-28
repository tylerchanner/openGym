/* Nutrient arithmetic. Pure, no imports: the server stores what these compute and the frontend
 * imports the same file for live previews (docs/nutrition/ARCHITECTURE.md, decision 2).
 *
 * A nutrient value is a finite number >= 0, or null for "unknown". null is never read as 0:
 * a total over items where one item does not know its fibre reports fibre as the sum of the
 * known ones and lists 'fibre' in `incomplete`. */

export const NUTRIENTS = Object.freeze(['kcal', 'protein', 'carbs', 'fat', 'satFat', 'fibre', 'sugars', 'salt']);
export const LABELS = Object.freeze({
  kcal: 'Calories', protein: 'Protein', carbs: 'Carbohydrate', fat: 'Fat', satFat: 'Saturates',
  fibre: 'Fibre', sugars: 'Sugars', salt: 'Salt'
});
// Grams of each per 100 g can never exceed 100; kcal per 100 g never exceeds pure fat's ~900.
const MAX_PER100 = { kcal: 950, protein: 100, carbs: 100, fat: 100, satFat: 100, fibre: 100, sugars: 100, salt: 100 };
const MICRO_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/** A finite number >= 0, or null. Strings like "12.5" and "12,5" are accepted (label typing). */
export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Round for storage and display. Totals are stored to 0.01 so re-summing never drifts. */
export const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

/** A clean per-100 map: every known key, unknowns null, optional micros. Out-of-range values throw. */
export function cleanPer100(raw = {}) {
  const out = {};
  for (const k of NUTRIENTS) {
    const v = num(raw[k]);
    if (v != null && v > MAX_PER100[k]) throw new RangeError(`${k} per 100 cannot be ${v}`);
    out[k] = v;
  }
  if (raw.micros && typeof raw.micros === 'object' && !Array.isArray(raw.micros)) {
    const m = {};
    for (const [k, v] of Object.entries(raw.micros).slice(0, 40)) {
      const n = num(v);
      if (MICRO_KEY.test(k) && n != null) m[k] = n;
    }
    if (Object.keys(m).length) out.micros = m;
  }
  return out;
}

/** Totals for `amount` g (or ml) of something with these per-100 values. */
export function scale(per100, amount) {
  const out = {};
  const f = amount / 100;
  for (const k of NUTRIENTS) out[k] = per100?.[k] == null ? null : round(per100[k] * f, 2);
  if (per100?.micros) out.micros = Object.fromEntries(Object.entries(per100.micros).map(([k, v]) => [k, round(v * f, 3)]));
  return out;
}

/** Multiply a totals map by a factor (half a portion, two servings). */
export function times(totals, factor) {
  const out = {};
  for (const k of NUTRIENTS) out[k] = totals?.[k] == null ? null : round(totals[k] * factor, 2);
  if (totals?.micros) out.micros = Object.fromEntries(Object.entries(totals.micros).map(([k, v]) => [k, round(v * factor, 3)]));
  if (totals?.incomplete?.length) out.incomplete = [...totals.incomplete];
  return out;
}

/** Sum totals maps. A key no item knows is null; a key some items do not know is in `incomplete`. */
export function sum(list) {
  const out = {}, incomplete = new Set();
  for (const k of NUTRIENTS) {
    let s = null;
    for (const t of list) {
      const v = t?.[k];
      if (v == null) incomplete.add(k);
      else s = (s ?? 0) + v;
    }
    out[k] = s == null ? null : round(s, 2);
    if (s == null) incomplete.delete(k);
  }
  const micros = {};
  for (const t of list) for (const [k, v] of Object.entries(t?.micros || {})) micros[k] = round((micros[k] || 0) + v, 3);
  if (Object.keys(micros).length) out.micros = micros;
  // An item that carried its own incomplete list (a recipe's total) passes it on.
  for (const t of list) for (const k of t?.incomplete || []) if (out[k] != null) incomplete.add(k);
  out.incomplete = NUTRIENTS.filter(k => incomplete.has(k));
  return out;
}

/** Units an amount can be given in. g/ml/kg/l are absolute; the rest need the food. */
export const UNITS = Object.freeze(['g', 'ml', 'kg', 'l', 'serving', 'package']);

/**
 * How many g (or ml, per the food's basis) a quantity is.
 *   item: { quantity, unit, servingId? }
 *   food: { basis: 'g'|'ml', servings: [{ id, name, amount }], packageSize }
 * Returns { amount, assumed? } or throws a RangeError naming what is missing.
 * `assumed` is set when g and ml were treated as equal because the unit did not match the basis.
 */
export function amountOf(item, food) {
  const q = num(item?.quantity);
  if (q == null) throw new RangeError('quantity missing');
  const unit = item.unit || 'g';
  const basis = food?.basis === 'ml' ? 'ml' : 'g';
  switch (unit) {
    case 'g': case 'ml': return unit === basis ? { amount: q } : { amount: q, assumed: true };
    case 'kg': case 'l': return (unit === 'kg') === (basis === 'g') ? { amount: q * 1000 } : { amount: q * 1000, assumed: true };
    case 'serving': {
      const list = food?.servings || [];
      const s = item.servingId ? list.find(x => x.id === item.servingId) : list[0];
      if (!s) throw new RangeError(item.servingId ? 'that serving no longer exists' : 'this food has no servings');
      const a = num(s.amount);
      if (a == null || a <= 0) throw new RangeError(`the serving "${s.name}" has no weight`);
      return { amount: q * a };
    }
    case 'package': {
      const p = num(food?.packageSize);
      if (p == null || p <= 0) throw new RangeError('this food has no package size');
      return { amount: q * p };
    }
    default: throw new RangeError(`unknown unit ${unit}`);
  }
}

/** One logged food: the amount eaten and its totals, from the food's per-100 values. */
export function foodTotals(food, item) {
  const { amount, assumed } = amountOf(item, food);
  return { amount: round(amount, 2), totals: scale(food.per100, amount), ...(assumed ? { assumed } : {}) };
}

/** What is left of today's targets: target minus eaten, never below 0; null when no target. */
export function remaining(targets, totals) {
  const out = {};
  for (const k of ['kcal', 'protein', 'carbs', 'fat', 'fibre']) {
    const t = num(targets?.[k]);
    out[k] = t == null ? null : round(Math.max(0, t - (totals?.[k] || 0)), 1);
  }
  return out;
}

/** Energy from macros (4/4/9, fibre 2): used to sanity-check a label, never to fill one in. */
export const macroKcal = p => (p.protein ?? 0) * 4 + (p.carbs ?? 0) * 4 + (p.fat ?? 0) * 9 + (p.fibre ?? 0) * 2;
