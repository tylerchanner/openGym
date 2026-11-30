/* A Draft is a Food that has not been saved yet: what a label photo, a barcode lookup or a recipe
 * import found, with every gap and doubt spelled out so the confirm screen can show them. */
import { cleanPer100 } from './core/nutrients.js';

const clip = (v, n) => String(v ?? '').replace(/\u0000/g, '').trim().slice(0, n);

/** `label` is the result of core/label.js normalizeLabel (or fromOpenFoodFacts, which includes one). */
export function labelDraft({ name, brand, barcode, category, kind = 'branded', servingName, ingredients, source }, label) {
  const barcodeOk = /^\d{8,14}$/.test(String(barcode || '').replace(/\s/g, '')) ? String(barcode).replace(/\s/g, '') : null;
  let per100;
  try { per100 = cleanPer100(label.per100); } catch (e) { if (!(e instanceof RangeError)) throw e; per100 = cleanPer100({}); label = { ...label, warnings: [...(label.warnings || []), e.message] }; }
  const serving = label.servingSize ? [{ id: null, name: clip(servingName, 60) || 'serving', amount: label.servingSize, variable: false }] : [];
  return {
    name: clip(name, 120) || 'Unnamed product', brand: clip(brand, 80), retailer: '', category: clip(category, 60), kind,
    barcode: barcodeOk, basis: label.basis, per100, servings: serving, aliases: [], packageSize: label.packageSize, price: null,
    source, verified: false, favourite: false, archived: false,
    notes: ingredients ? clip(`Ingredients: ${ingredients}`, 2000) : '', productPhoto: null, labelPhoto: null,
    estimated: label.estimated || [], missing: label.missing || [], warnings: label.warnings || []
  };
}
