/* Nutrition labels: whatever was read off a pack (by the AI, by Open Food Facts or typed in)
 * turned into per-100 values, with every conversion and every gap said out loud.
 *
 * UK and EU labels give values per 100 g or ml, often per serving too, and sometimes only per
 * pack. Energy comes in kJ and kcal, and salt sometimes only as sodium. None of these
 * conversions is guessed silently: a value worked out from another one is listed in
 * `estimated`, a value nowhere to be found is listed in `missing`, and anything that does not
 * add up is a warning the confirm screen shows before the food is saved. */
import { NUTRIENTS, num, round, macroKcal } from './nutrients.js';

export const KJ_PER_KCAL = 4.184;
export const SALT_PER_SODIUM = 2.5;   // the EU/UK labelling rule (Regulation 1169/2011, Annex I)

/**
 * input: {
 *   basis: 'per100' | 'perServing' | 'perPackage',
 *   unit: 'g' | 'ml',
 *   servingSize?, packageSize?, servingsPerPack?,
 *   values: { energyKj?, energyKcal?, protein?, carbs?, sugars?, fat?, satFat?, fibre?, salt?, sodium? }
 * }
 * returns { per100, basis: 'g'|'ml', servingSize, packageSize, estimated, missing, warnings }
 * or throws RangeError when the values cannot be put on a per-100 footing at all.
 */
export function normalizeLabel(input) {
  const v = input?.values || {};
  const unit = input?.unit === 'ml' ? 'ml' : 'g';
  const servingSize = num(input?.servingSize);
  const servings = num(input?.servingsPerPack);
  let packageSize = num(input?.packageSize);
  const estimated = [], warnings = [];
  if (packageSize == null && servingSize && servings) { packageSize = round(servingSize * servings, 1); estimated.push('packageSize'); }

  let factor;
  switch (input?.basis || 'per100') {
    case 'per100': factor = 1; break;
    case 'perServing':
      if (!servingSize) throw new RangeError('the values are per serving, but the serving size is missing');
      factor = 100 / servingSize; break;
    case 'perPackage':
      if (!packageSize) throw new RangeError('the values are per pack, but the pack size is missing');
      factor = 100 / packageSize; break;
    default: throw new RangeError(`unknown basis ${input.basis}`);
  }

  const raw = {
    kcal: num(v.energyKcal), protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat),
    satFat: num(v.satFat), fibre: num(v.fibre), sugars: num(v.sugars), salt: num(v.salt)
  };
  const kj = num(v.energyKj);
  if (raw.kcal == null && kj != null) { raw.kcal = kj / KJ_PER_KCAL; estimated.push('kcal'); }
  else if (raw.kcal != null && kj != null && Math.abs(kj / KJ_PER_KCAL - raw.kcal) > Math.max(5, raw.kcal * 0.08)) {
    warnings.push(`kJ and kcal disagree: ${kj} kJ is about ${Math.round(kj / KJ_PER_KCAL)} kcal, the label says ${raw.kcal}`);
  }
  const sodium = num(v.sodium);
  if (raw.salt == null && sodium != null) { raw.salt = sodium * SALT_PER_SODIUM; estimated.push('salt'); }

  const per100 = {};
  for (const k of NUTRIENTS) per100[k] = raw[k] == null ? null : round(raw[k] * factor, 2);
  const missing = NUTRIENTS.filter(k => per100[k] == null);

  // The checks that catch per-serving values typed into per-100 boxes, and misreads.
  if (unit === 'g') {
    const grams = ['protein', 'carbs', 'fat', 'fibre', 'salt'].reduce((s, k) => s + (per100[k] || 0), 0);
    if (grams > 102) warnings.push(`protein, carbohydrate, fat, fibre and salt add up to ${round(grams, 0)} g per 100 g`);
  }
  if (per100.kcal != null && per100.kcal > 900) warnings.push(`${round(per100.kcal, 0)} kcal per 100 is more than pure fat`);
  if (per100.sugars != null && per100.carbs != null && per100.sugars > per100.carbs + 0.5) warnings.push('sugars are more than total carbohydrate');
  if (per100.satFat != null && per100.fat != null && per100.satFat > per100.fat + 0.5) warnings.push('saturates are more than total fat');
  if (per100.kcal != null && per100.protein != null && per100.carbs != null && per100.fat != null) {
    const est = macroKcal(per100);
    if (Math.abs(est - per100.kcal) > Math.max(25, per100.kcal * 0.2)) {
      warnings.push(`the macros come to about ${Math.round(est)} kcal per 100, the label says ${Math.round(per100.kcal)}`);
    }
  }
  return { per100, basis: unit, servingSize, packageSize, estimated, missing, warnings };
}

/** An Open Food Facts product (API v2 `product`) as a label input plus the food's other fields. */
export function fromOpenFoodFacts(p) {
  if (!p || typeof p !== 'object') return null;
  const n = p.nutriments || {};
  const unit = /\bml\b|\bl\b|cl\b/i.test(String(p.quantity || '')) || n['energy-kcal_unit'] === 'ml' ? 'ml' : 'g';
  const pkg = num(p.product_quantity);
  const g = k => num(n[k + '_100g']);
  const label = normalizeLabel({
    basis: 'per100', unit, packageSize: pkg, servingSize: num(p.serving_quantity),
    values: {
      energyKcal: g('energy-kcal'), energyKj: g('energy-kj') ?? (n['energy_unit'] === 'kJ' ? g('energy') : null),
      protein: g('proteins'), carbs: g('carbohydrates'), sugars: g('sugars'), fat: g('fat'),
      satFat: g('saturated-fat'), fibre: g('fiber'), salt: g('salt'), sodium: g('sodium')
    }
  });
  return {
    name: String(p.product_name_en || p.product_name || '').trim().slice(0, 120),
    brand: String(p.brands || '').split(',')[0].trim().slice(0, 80),
    barcode: String(p.code || '').slice(0, 32),
    category: String(p.categories_tags?.[0] || '').replace(/^en:/, '').replace(/-/g, ' ').slice(0, 60),
    serving: num(p.serving_quantity) ? { name: String(p.serving_size || 'serving').slice(0, 40), amount: num(p.serving_quantity) } : null,
    ...label
  };
}
