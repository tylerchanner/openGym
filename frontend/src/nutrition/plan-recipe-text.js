// A pasted recipe, read without any AI: the title, "serves 4", one ingredient per line
// ("500 g chicken breast, diced") and the method. Pure. matchIngredients() then looks each
// ingredient up among the saved foods.
//
// shortcut: counts ("2 eggs", "3 cloves garlic") become unit "serving" and tins or packs become
// "package", which only means something if the saved food has a serving or package size. The
// recipe screen shows the ones that do not add up as problems; upgrade by teaching it more units.

const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }
const UNITS = [
  // [pattern, unit, multiplier into that unit]
  [/^(kg|kgs|kilograms?|kilos?)$/, 'kg', 1], [/^(g|gr|grams?|gms?)$/, 'g', 1],
  [/^(ml|millilit(?:re|er)s?)$/, 'ml', 1], [/^(l|lit(?:re|er)s?)$/, 'l', 1],
  [/^(tbsps?|tablespoons?)$/, 'ml', 15], [/^(tsps?|teaspoons?)$/, 'ml', 5], [/^cups?$/, 'ml', 240],
  [/^(tins?|cans?|packs?|packets?|jars?|pots?|bags?)$/, 'package', 1],
  [/^(cloves?|slices?|pieces?|fillets?|sticks?|sprigs?|handfuls?|bunch(?:es)?)$/, 'serving', 1],
]
const HEAD_ING = /^(ingredients?|what you.?ll need|you will need)\s*:?$/i
const HEAD_METHOD = /^(method|instructions?|directions?|steps?|preparation|to make|how to make it)\s*:?$/i
const SERVES = /\b(?:serves?|servings?|makes?|yields?|portions?)\s*:?\s*(\d{1,2})\b/i

const num = s => {
  s = String(s).trim()
  const tail = FRACTIONS[s.slice(-1)]
  if (tail) return (s.length > 1 ? Number(s.slice(0, -1)) : 0) + tail
  const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/)
  if (mixed) return +mixed[1] + +mixed[2] / +mixed[3]
  const frac = s.match(/^(\d+)\/(\d+)$/)
  if (frac) return +frac[1] / +frac[2]
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const QTY = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?[¼½¾⅓⅔]?|[¼½¾⅓⅔])(?:\s*(?:-|to)\s*\d+(?:[.,]\d+)?)?\s*(.*)$/i

/**
 * One ingredient line to { said, quantity, unit, words, note }.
 * "500 g chicken breast, diced" -> 500, g, "chicken breast", "diced".
 * A line without a number ("salt, to taste") has quantity null: the recipe screen then asks for it.
 */
export function parseIngredientLine(line) {
  const said = String(line || '').replace(/^[\s\-*•·•\d]+[.)]\s+/, '').replace(/^[\s\-*•·•]+/, '').trim()
  if (!said) return null
  let rest = said, quantity = null, unit = null
  const m = said.match(QTY)
  if (m) {
    quantity = num(m[1])
    rest = m[2]
    const w = rest.match(/^([A-Za-z]+)\.?\s*(.*)$/)
    if (w) {
      const hit = UNITS.find(([re]) => re.test(w[1].toLowerCase()))
      if (hit) { unit = hit[1]; quantity = quantity == null ? null : quantity * hit[2]; rest = w[2] }
    }
    if (!unit) unit = 'serving'
  }
  rest = rest.replace(/^of\s+/i, '')
  const paren = [...rest.matchAll(/\(([^)]*)\)/g)].map(x => x[1])
  rest = rest.replace(/\([^)]*\)/g, ' ')
  const comma = rest.indexOf(',')
  const words = (comma >= 0 ? rest.slice(0, comma) : rest).replace(/\s+/g, ' ').trim().toLowerCase()
  const note = [comma >= 0 ? rest.slice(comma + 1).trim() : '', ...paren].filter(Boolean).join('; ')
  if (!words) return null
  return { said, quantity: quantity == null ? null : Math.round(quantity * 100) / 100, unit: m ? unit : null, words, note }
}

const looksLikeIngredient = l => QTY.test(l) && /^\s*[\d¼½¾⅓⅔]/.test(l) && l.length < 80

/** { name, servings, ingredients: [...], instructions } from pasted text. Never throws. */
export function parseRecipeText(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  let mode = lines.some(l => HEAD_ING.test(l)) ? 'before' : 'auto'
  let name = '', servings = null
  const ingredients = [], method = []
  for (const line of lines) {
    if (HEAD_ING.test(line)) { mode = 'ing'; continue }
    if (HEAD_METHOD.test(line)) { mode = 'method'; continue }
    const s = line.match(SERVES)
    if (s && line.length < 40 && !looksLikeIngredient(line)) { servings = +s[1]; continue }
    if (mode === 'method') { method.push(line.replace(/^\d+[.)]\s*/, '')); continue }
    if (mode === 'ing') { const p = parseIngredientLine(line); if (p) ingredients.push(p); continue }
    if (mode === 'before') { if (!name) name = line; continue }
    // No headings: numbered or long sentences are method, a leading amount is an ingredient, the first short line is the title.
    if (looksLikeIngredient(line) && !/^\d+[.)]\s/.test(line)) { const p = parseIngredientLine(line); if (p) ingredients.push(p) }
    else if (!name && line.length < 70 && !/[.!?]$/.test(line)) name = line
    else method.push(line.replace(/^\d+[.)]\s*/, ''))
  }
  return { name, servings, ingredients, instructions: method.join('\n') }
}

/**
 * Looks each parsed ingredient up among the saved foods (the first hit wins; the recipe screen
 * shows what was chosen so it can be swapped). `search(q)` resolves to a Food[].
 * Returns a recipe draft { name, servings, instructions, items, unmatched }.
 */
export async function matchIngredients(parsed, search) {
  const items = [], unmatched = []
  for (const ing of parsed.ingredients) {
    let hit = null
    try { hit = (await search(ing.words))?.[0] || null } catch { hit = null }
    if (!hit) { unmatched.push({ said: ing.said, quantity: ing.quantity, unit: ing.unit }); continue }
    const unit = ing.unit || hit.basis || 'g'
    items.push({ foodId: hit.id, quantity: ing.quantity, unit, servingId: null, state: 'raw', note: ing.note || '', alternatives: [], food: hit })
  }
  return { name: parsed.name, servings: parsed.servings, instructions: parsed.instructions, items, unmatched }
}
