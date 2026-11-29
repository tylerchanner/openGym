// Can a recipe be cooked from what the pantry holds? A rough yes or no for a badge: an ingredient
// counts as there when a batch that is not out and not expired holds it (or one of its
// substitutes), and, when both sides are weights or volumes, enough of it. Stock kept only as
// ok / low / out is taken at its word. The suggest op does the careful version.

const base = (q, unit) => (q == null ? null : unit === 'g' || unit === 'ml' ? q : unit === 'kg' || unit === 'l' ? q * 1000 : null)

export function canMake(recipe, pantryItems, today) {
  const missing = []
  for (const it of recipe?.items || []) {
    const ids = [it.foodId, ...(it.alternatives || [])]
    const rows = (pantryItems || []).filter(p => ids.includes(p.foodId) && p.state !== 'out' && !(p.expires && p.expires < today) && (p.quantity == null || p.quantity > 0))
    let ok = rows.length > 0
    if (ok && !rows.some(r => r.quantity == null)) {
      const need = base(it.quantity, it.unit)
      const have = rows.filter(r => r.foodId === it.foodId).reduce((s, r) => s + (base(r.quantity, r.unit) ?? Infinity), 0)
      if (need != null && have < need * 0.999 && !rows.some(r => r.foodId !== it.foodId)) ok = false
    }
    if (!ok) missing.push(it.foodId)
  }
  return { ok: !!(recipe?.items || []).length && !missing.length, missing }
}
