// The recipe editor's data helpers: a blank recipe, what the server sends and receives, and the
// foods behind the ingredients (recipeNutrition needs each food, so they are fetched once).
import { rpc } from './api.js'

let seq = 0
export const newKey = () => 'k' + (++seq) + Math.random().toString(36).slice(2, 6)

export const emptyRecipe = () => ({
  id: null, name: '', description: '', servings: 4, prepMin: null, cookMin: null, instructions: '', difficulty: null,
  tags: [], storage: '', freezable: false, reheatable: false, rating: null, notes: '', cookedWeight: null, photo: null,
  archived: false, items: [],
})

const editItem = i => ({
  k: newKey(), id: i.id, foodId: i.foodId, quantity: i.quantity ?? null, unit: i.unit || 'g', servingId: i.servingId || null,
  state: i.state === 'cooked' ? 'cooked' : 'raw', note: i.note || '', alternatives: [...(i.alternatives || [])],
})

/** A server recipe (or an AI draft) as editor state: ingredients get a local key. */
export const toEditable = r => ({ ...emptyRecipe(), ...r, tags: [...(r?.tags || [])], items: (r?.items || []).map(editItem), nutrition: undefined })

/** What recipes.save takes: no local keys, no computed nutrition, no empty ingredient rows. */
export function toPayload(r) {
  const { nutrition: _n, unmatched: _u, ...rest } = r
  return {
    ...rest,
    servings: Number(rest.servings) || 1,
    items: (r.items || []).filter(i => i.foodId).map(({ k: _k, food: _f, ...i }) => i),
  }
}

/** Fetches the foods a recipe uses (ingredients and their alternatives) that are not known yet. */
export async function loadFoods(recipe, known = {}) {
  const ids = new Set()
  for (const i of recipe.items || []) { ids.add(i.foodId); for (const a of i.alternatives || []) ids.add(a) }
  const need = [...ids].filter(id => id && !known[id])
  const got = await Promise.all(need.map(id => rpc('foods.get', { id }).catch(() => null)))
  const out = { ...known }
  need.forEach((id, n) => { if (got[n]) out[id] = got[n] })
  return out
}

/** An imported draft folded into what is already in the editor: it fills blanks, ingredients are added. */
export function mergeDraft(recipe, draft) {
  const items = (draft.items || []).map(i => ({ ...editItem(i), k: newKey() }))
  return {
    ...recipe,
    name: recipe.name || draft.name || '',
    description: recipe.description || draft.description || '',
    servings: draft.servings || recipe.servings,
    prepMin: recipe.prepMin ?? draft.prepMin ?? null,
    cookMin: recipe.cookMin ?? draft.cookMin ?? null,
    instructions: recipe.instructions || draft.instructions || '',
    tags: [...new Set([...(recipe.tags || []), ...(draft.tags || [])])],
    items: [...recipe.items, ...items],
  }
}
