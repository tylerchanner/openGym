/* What the AI is allowed to answer, and the check that it did.
 *
 * Each schema goes to the provider as the requested JSON shape and is enforced again here by
 * `check`, whatever the provider promised: a model that drifts out of shape is an error the
 * user sees, never a half-saved entry. The AI only ever proposes ids, quantities and units;
 * every calorie is computed afterwards from stored data (nutrients.js). */

const S = (type, extra = {}) => ({ type, ...extra });
const str = (max = 200) => S('string', { maxLength: max });
const numN = S(['number', 'null'], { minimum: 0 });
const strN = (max = 200) => S(['string', 'null'], { maxLength: max });
const obj = (properties, required = Object.keys(properties)) => S('object', { properties, required });

export const UNIT_ENUM = ['g', 'ml', 'kg', 'l', 'serving', 'package', 'portion'];
export const MEAL_ENUM = ['breakfast', 'lunch', 'dinner', 'snacks', 'drinks', 'supplements', 'other'];

/* "I had 150 g of chicken breast and one scoop of my whey" */
export const LOG_SCHEMA = obj({
  items: S('array', { maxItems: 20, items: obj({
    said: str(120),                                    // the words this item came from
    foodId: strN(40),                                  // a saved food from the shortlist, or null
    recipeId: strN(40),                                // a saved recipe, or null
    quantity: numN,                                    // null when the request gave none
    unit: S(['string', 'null'], { enum: [...UNIT_ENUM, null] }),
    servingName: strN(60),                             // e.g. "scoop", when unit is serving
    confidence: S('number', { minimum: 0, maximum: 1 })
  }) }),
  meal: S(['string', 'null'], { enum: [...MEAL_ENUM, null] }),
  // "the same lunch I had yesterday": copy a past meal instead of naming foods.
  repeat: S(['object', 'null'], { properties: { daysAgo: S('integer', { minimum: 0, maximum: 60 }), meal: S(['string', 'null'], { enum: [...MEAL_ENUM, null] }) }, required: ['daysAgo', 'meal'] }),
  question: strN(300)                                  // what to ask back when something is unclear
});

const VALUES = obj({
  energyKj: numN, energyKcal: numN, protein: numN, carbs: numN, sugars: numN,
  fat: numN, satFat: numN, fibre: numN, salt: numN, sodium: numN
});

/* A photo of a nutrition label, pack, supplement tub or ready meal. */
export const LABEL_SCHEMA = obj({
  name: strN(120), brand: strN(80), barcode: strN(32),
  basis: S('string', { enum: ['per100', 'perServing', 'perPackage'] }),
  unit: S('string', { enum: ['g', 'ml'] }),
  servingSize: numN, servingName: strN(60), packageSize: numN, servingsPerPack: numN,
  values: VALUES,
  // When a label shows both per 100 and per serving, the per-serving column too, as a cross-check.
  perServingValues: S(['object', 'null'], { properties: VALUES.properties, required: [] }),
  ingredients: strN(1500),
  unreadable: S('array', { maxItems: 12, items: str(40) }),
  notes: strN(300)
});

/* Several labels at once: a meal deal, a receipt-free "what I bought for lunch". */
export const LABELS_SCHEMA = obj({ products: S('array', { maxItems: 6, items: LABEL_SCHEMA }) });

/* A photo of a plated meal: an estimate, and labelled as one everywhere it is shown. */
export const MEAL_PHOTO_SCHEMA = obj({
  items: S('array', { maxItems: 12, items: obj({
    name: str(80), foodId: strN(40), grams: numN,
    per100: obj({ kcal: numN, protein: numN, carbs: numN, fat: numN }),
    confidence: S('number', { minimum: 0, maximum: 1 })
  }) }),
  caveat: strN(300)
});

/* "Creamy Cajun chicken pasta: 500 g chicken, 300 g pasta, ..., four portions" */
export const RECIPE_SCHEMA = obj({
  name: str(120), description: strN(500), servings: S('number', { minimum: 1, maximum: 50 }),
  prepMin: numN, cookMin: numN,
  ingredients: S('array', { maxItems: 40, items: obj({
    said: str(120), foodId: strN(40), quantity: numN,
    unit: S(['string', 'null'], { enum: [...UNIT_ENUM, null] }),
    state: S('string', { enum: ['raw', 'cooked'] })
  }) }),
  instructions: strN(4000), tags: S('array', { maxItems: 10, items: str(30) }),
  reheatable: S(['boolean', 'null']), freezable: S(['boolean', 'null'])
});

/* "Something under 20 minutes that isn't pasta": the measurable part, as filters. */
export const FILTERS_SCHEMA = obj({
  maxMinutes: numN, exclude: S('array', { maxItems: 10, items: str(40) }), include: S('array', { maxItems: 10, items: str(40) }),
  portable: S('boolean'), batchDays: numN, readyNow: S('boolean'), meal: S(['string', 'null'], { enum: [...MEAL_ENUM, null] })
});

/* The AI's word on the ranked candidates: an order and a reason, by id only. */
export const SUGGEST_SCHEMA = obj({
  picks: S('array', { maxItems: 6, items: obj({ id: str(40), why: str(240) }) }),
  ideas: S('array', { maxItems: 3, items: obj({ name: str(80), why: str(240), uses: S('array', { maxItems: 8, items: str(60) }) }) })
});

/* A week of meals: recipe and food ids from the lists it was given, on dates it was given. */
export const PLAN_SCHEMA = obj({
  days: S('array', { maxItems: 14, items: obj({
    date: str(10),
    meals: S('array', { maxItems: 6, items: obj({
      meal: S('string', { enum: MEAL_ENUM }), recipeId: strN(40), foodId: strN(40), servings: numN, leftover: S('boolean')
    }) })
  }) }),
  note: strN(400)
});

const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeOk = (want, v) => [].concat(want).some(t => t === typeOf(v) || (t === 'number' && typeOf(v) === 'integer'));

/** The first way `value` breaks `schema`, as a path and a reason, or null when it fits. */
export function check(schema, value, path = '$') {
  if (!typeOk(schema.type, value)) return `${path}: expected ${[].concat(schema.type).join(' or ')}`;
  if (schema.enum && !schema.enum.includes(value)) return `${path}: not one of the allowed values`;
  if (typeof value === 'string' && schema.maxLength != null && value.length > schema.maxLength) return `${path}: too long`;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return `${path}: not a number`;
    if (schema.minimum != null && value < schema.minimum) return `${path}: below ${schema.minimum}`;
    if (schema.maximum != null && value > schema.maximum) return `${path}: above ${schema.maximum}`;
  }
  if (Array.isArray(value)) {
    if (schema.maxItems != null && value.length > schema.maxItems) return `${path}: too many items`;
    for (let i = 0; i < value.length; i++) { const e = schema.items && check(schema.items, value[i], `${path}[${i}]`); if (e) return e; }
  } else if (value && typeof value === 'object') {
    for (const k of schema.required || []) if (!(k in value)) return `${path}.${k}: missing`;
    for (const [k, sub] of Object.entries(schema.properties || {})) {
      if (k in value) { const e = check(sub, value[k], `${path}.${k}`); if (e) return e; }
    }
  }
  return null;
}

/** Pull the first JSON object out of a model's text (it may be fenced), or null. */
export function parseJson(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch { /* fall through to the first {...} */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

/** parseJson + check in one: { value } or { error }. */
export function validate(schema, text) {
  const value = typeof text === 'string' ? parseJson(text) : text;
  if (value == null) return { error: 'the AI did not answer with JSON' };
  const e = check(schema, value);
  return e ? { error: `the AI answered in the wrong shape (${e})` } : { value };
}
