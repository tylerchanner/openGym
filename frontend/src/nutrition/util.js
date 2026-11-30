// Small helpers the Food screens share. Nothing here does nutrition arithmetic of its own: totals
// come from the server or from api/nutrition/core (the same files the server uses).
import { todayISO } from '../lib/format.js'
import { nav, onSheetEntry } from '../lib/nav.js'
import { decodeImage } from '../lib/media-ingest.js'
import { foodTotals, round } from '../../../api/nutrition/core/nutrients.js'
import { KJ_PER_KCAL } from '../../../api/nutrition/core/label.js'

export const DEFAULT_MEALS = [
  { id: 'breakfast', name: 'Breakfast', on: true }, { id: 'lunch', name: 'Lunch', on: true },
  { id: 'dinner', name: 'Dinner', on: true }, { id: 'snacks', name: 'Snacks', on: true },
  { id: 'drinks', name: 'Drinks', on: true }, { id: 'supplements', name: 'Supplements', on: true },
]

export const msg = e => (e && e.message) || 'Something went wrong. Try again.'

/** Day arithmetic at local noon, so a clock change can never move it to the neighbouring day. */
export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}
export { todayISO }

/** kJ for a kcal value, with the label constant the server uses. */
export const kjOf = kcal => (kcal == null ? null : round(kcal * KJ_PER_KCAL, 0))

/** Meals the person has switched on, in order. A meal with entries always shows. */
export function visibleMeals(meals, entries = []) {
  const list = (meals?.length ? meals : DEFAULT_MEALS)
  const used = new Set(entries.map(e => e.meal))
  const out = list.filter(m => m.on || used.has(m.id))
  for (const id of used) if (!list.some(m => m.id === id)) out.push({ id, name: id.charAt(0).toUpperCase() + id.slice(1), on: true })
  return out
}
export const mealName = (meals, id) => (meals || DEFAULT_MEALS).find(m => m.id === id)?.name || (id ? id.charAt(0).toUpperCase() + id.slice(1) : '')

/** Which meal fits the hour: breakfast, lunch, a snack, dinner. Only meals that are on count. */
export function defaultMeal(meals, hour = new Date().getHours()) {
  const on = (meals?.length ? meals : DEFAULT_MEALS).filter(m => m.on)
  const want = hour < 11 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 17 ? 'snacks' : hour < 21 ? 'dinner' : 'snacks'
  return (on.find(m => m.id === want) || on.find(m => m.id === 'snacks') || on[0] || { id: want }).id
}

// ---- the diary changed: Today listens, so a sheet never has to know who is behind it

const EVENT = 'nutrition:diary'
export const diaryChanged = () => { try { window.dispatchEvent(new Event(EVENT)) } catch { /* no window */ } }
export function onDiaryChanged(fn) { window.addEventListener(EVENT, fn); return () => window.removeEventListener(EVENT, fn) }

/** Close a sheet, then go to a route (with router state). The new page takes the sheet's history entry. */
export function goTo(close, to, state) {
  const replace = onSheetEntry()
  close?.()
  const opts = { ...(replace ? { replace: true } : {}), ...(state ? { state } : {}) }
  nav(to, Object.keys(opts).length ? opts : undefined)
}

// ---- units: how a quantity of one food is chosen

/** [{ key, label, unit, servingId? }]: the basis (g or ml), each fixed serving, the package. */
export function unitOptions(food) {
  const basis = food?.basis === 'ml' ? 'ml' : 'g'
  const out = [{ key: 'base', label: basis, unit: basis }]
  ;(food?.servings || []).forEach((s, i) => {
    if (s.variable || !(Number(s.amount) > 0)) return   // "weigh each time": it is entered in g or ml
    out.push({ key: 's:' + (s.id ?? 'd' + i), label: s.name || 'serving', unit: 'serving', servingId: s.id ?? 'd' + i })
  })
  if (Number(food?.packageSize) > 0) out.push({ key: 'pkg', label: 'pack', unit: 'package' })
  return out
}

/** The first fixed serving, else 100 g (or ml): what a food is logged as before anyone changes it. */
export function defaultChoice(food) {
  const s = unitOptions(food).find(o => o.unit === 'serving')
  return s ? { key: s.key, qty: 1 } : { key: 'base', qty: 100 }
}

/** The LogItem for a food, a unit choice and a quantity. */
export function toItem(food, choice) {
  const o = unitOptions(food).find(x => x.key === choice.key) || unitOptions(food)[0]
  return { foodId: food.id, quantity: choice.qty, unit: o.unit, ...(o.servingId ? { servingId: o.servingId } : {}) }
}

/** { amount, totals } for a choice, or null when it cannot be worked out (no weight, bad number). */
export function previewTotals(food, choice) {
  if (!food || !(choice?.qty > 0)) return null
  try { return foodTotals(food, toItem(food, choice)) } catch { return null }
}

/** The next quantity: quarters under 1, halves above for servings and packs; 5 or 10 for g and ml. */
export function stepQty(choiceKey, v, dir) {
  if (choiceKey === 'base') { const s = v < 50 ? 5 : 10; return Math.max(0, dir > 0 ? v + s : v - s) }
  if (dir > 0) return v < 1 ? v + 0.25 : v + 0.5
  return v <= 1 ? Math.max(0.25, v - 0.25) : v - 0.5
}

/** A draft food's servings carry no ids yet; give them stable ones so a unit choice can point at one. */
export const previewFood = d => ({ ...d, servings: (d.servings || []).map((s, i) => ({ ...s, id: s.id ?? 'd' + i })) })

/** After a draft is saved, point an item's serving at the saved serving (same position). */
export function remapServing(item, saved) {
  if (!item.servingId || (saved.servings || []).some(s => s.id === item.servingId)) return item
  const i = Number(String(item.servingId).slice(1))
  return { ...item, servingId: saved.servings?.[i]?.id }
}

// ---- stock lines the server returns (recipes.prepare, diary.add)

/** The amount of a stock line: "500 g" (the g/ml when known, else what was short, else the pantry's own unit). */
export function stockAmount(d) {
  const q = d.amount != null ? [d.amount, d.basis] : d.short != null ? [d.short, d.unit] : d.delta != null ? [Math.abs(d.delta), d.unit] : null
  return q ? round(q[0], 2) + (q[1] ? ' ' + q[1] : '') : ''
}
/** One stock line: "Chicken breast fillets: 500 g". */
export const stockText = d => d.name + (stockAmount(d) ? ': ' + stockAmount(d) : '')

// ---- diary entry -> LogItem (templates, repeats)

export function entryToItem(e) {
  const grams = Number(e.amount) > 0 ? e.amount : null
  if (e.foodId) {
    const unit = e.unit === 'ml' ? 'ml' : 'g'
    return grams ? { foodId: e.foodId, quantity: grams, unit } : { foodId: e.foodId, quantity: e.quantity, unit: e.unit || 'g' }
  }
  if (e.recipeId) return e.unit === 'g' ? { recipeId: e.recipeId, grams: e.quantity } : { recipeId: e.recipeId, servings: e.quantity }
  if (e.preparedId) return e.unit === 'g' ? { preparedId: e.preparedId, grams: e.quantity } : { preparedId: e.preparedId, portions: e.quantity }
  if (e.per100 && grams) return { estimate: { name: e.name, grams, per100: e.per100 } }
  const t = e.totals || {}
  return { quick: { name: e.name, kcal: t.kcal ?? 0, ...(t.protein != null ? { protein: t.protein } : {}), ...(t.carbs != null ? { carbs: t.carbs } : {}), ...(t.fat != null ? { fat: t.fat } : {}) } }
}

// ---- photos: shrink on the phone before anything is uploaded

/** A picked photo as a JPEG data URL, at most `edge` px on its long side. */
export async function compressPhoto(file, edge = 1280, quality = 0.82) {
  const pic = await decodeImage(file, file.type || 'image/jpeg')
  try {
    const k = Math.min(1, edge / Math.max(pic.width, pic.height))
    const w = Math.max(1, Math.round(pic.width * k)), h = Math.max(1, Math.round(pic.height * k))
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h)
    ctx.drawImage(pic.source, 0, 0, w, h)
    const url = canvas.toDataURL('image/jpeg', quality)
    canvas.width = 0; canvas.height = 0
    return url
  } finally { pic.close() }
}

// ---- drafts (a label read by the AI, an Open Food Facts product, a typed-in start)

/** A draft food's servings as a Food has them (the server's Draft always has a `servings` list). */
export const draftServings = d => (d?.servings || []).map(s => ({ ...(s.id ? { id: s.id } : {}), name: s.name || 'serving', amount: s.amount ?? null, variable: !!s.variable }))

/** The serving a table shows next to per 100: the first one with a weight. */
export const tableServing = d => draftServings(d).find(s => s.amount > 0) || null

const NO_NUTRIENTS = { kcal: null, protein: null, carbs: null, fat: null, satFat: null, fibre: null, sugars: null, salt: null }

/** A full Food-shaped object (no id) from a draft or nothing: what FoodEdit starts with. Unknown stays null. */
export function foodFromDraft(d = {}) {
  return {
    ...(d.id ? { id: d.id } : {}),
    name: d.name || '', brand: d.brand || '', retailer: d.retailer || '', category: d.category || '',
    kind: d.kind || 'branded', barcode: d.barcode || '', basis: d.basis === 'ml' ? 'ml' : 'g',
    per100: { ...NO_NUTRIENTS, ...(d.per100 || {}) }, servings: draftServings(d), aliases: d.aliases || [],
    packageSize: d.packageSize ?? null, price: d.price ?? null, source: d.source || 'manual', verified: !!d.verified,
    favourite: !!d.favourite, archived: !!d.archived, notes: d.notes || '', productPhoto: d.productPhoto ?? null, labelPhoto: d.labelPhoto ?? null,
  }
}

/** What foods.save is sent: the Food's own fields only (never estimated/missing/warnings or the usage counters). */
export function foodPayload(f) {
  const { id, name, brand, retailer, category, kind, barcode, basis, per100, servings, aliases, packageSize, price, source, verified, notes, productPhoto, labelPhoto } = f
  return {
    ...(id ? { id } : {}), name: String(name || '').trim(), brand, retailer, category, kind, barcode, basis, per100,
    servings: (servings || []).filter(s => String(s.name || '').trim()).map(s => ({ ...(s.id ? { id: s.id } : {}), name: s.name.trim(), amount: s.amount ?? null, variable: !!s.variable })),
    aliases, packageSize, price, source, verified: !!verified, notes, productPhoto, labelPhoto,
  }
}

export const KINDS = [['generic', 'Generic'], ['branded', 'Branded'], ['supplement', 'Supplement'], ['drink', 'Drink'], ['meal_deal', 'Meal deal'], ['ready_meal', 'Ready meal']]
export const SOURCES = [['manual', 'Typed in'], ['label', 'From a label'], ['barcode', 'From a barcode'], ['ai', 'From the AI'], ['estimate', 'An estimate']]
