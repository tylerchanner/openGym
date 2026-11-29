// Shopping list arithmetic for the screen: what to show where, and what is left to pay.
import { nt } from './i18n.js'

const ANY_SHOP = () => nt('Any shop')
const NO_AISLE = () => nt('Other')

/**
 * Unticked rows grouped for walking round a shop. 'shop' groups by retailer, then category;
 * 'aisle' by category alone. Groups and rows are sorted so the list never reshuffles on a tick.
 * Returns [{ key, title, sub: [{ key, title, rows }] }]; with 'aisle' each group has one unnamed sub.
 */
export function groupItems(items, mode = 'shop') {
  const todo = items.filter(i => !i.checked)
  const by = (list, f) => {
    const m = new Map()
    for (const i of list) { const k = f(i); if (!m.has(k)) m.set(k, []); m.get(k).push(i) }
    return m
  }
  const byPos = (a, b) => (a.position ?? 0) - (b.position ?? 0) || (a.name || '').localeCompare(b.name || '')
  const cmpKey = (a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))
  if (mode === 'aisle') {
    return [...by(todo, i => i.category || '')].sort(([a], [b]) => cmpKey(a, b))
      .map(([cat, rows]) => ({ key: cat, title: cat || NO_AISLE(), sub: [{ key: '', title: '', rows: rows.sort(byPos) }] }))
  }
  return [...by(todo, i => i.retailer || '')].sort(([a], [b]) => cmpKey(a, b)).map(([shop, rows]) => ({
    key: shop, title: shop || ANY_SHOP(),
    sub: [...by(rows, i => i.category || '')].sort(([a], [b]) => cmpKey(a, b)).map(([cat, r]) => ({ key: cat, title: cat, rows: r.sort(byPos) })),
  }))
}

/** What the unticked rows should cost, from the prices that are known; `unknown` counts the rest. */
export function remainingCost(items) {
  const todo = items.filter(i => !i.checked)
  const known = todo.filter(i => i.price != null)
  return { total: Math.round(known.reduce((s, i) => s + Number(i.price), 0) * 100) / 100, unknown: todo.length - known.length, count: todo.length }
}

/** True for a row the generator kept because the pantry only says "ok" for it. */
export const maybeHave = i => !!(i.maybeHave || /\b(may|might|maybe)\s+(have|already)|\bmaybe have\b/i.test(i.note || ''))

/** "2 x 500 g" when the pack size is known, "2 packs" when only the count is, else the amount. */
export function packText(i) {
  const unit = i.unit ? ' ' + i.unit : ''
  if (i.packs > 0 && i.packageSize) return i.packs + ' x ' + i.packageSize + unit
  if (i.packs > 0 && i.quantity) return (i.packs === 1 ? nt('1 pack') : nt('{0} packs', i.packs)) + ' (' + Math.round(i.quantity * 10) / 10 + unit + ')'
  if (i.packs > 0) return i.packs === 1 ? nt('1 pack') : nt('{0} packs', i.packs)
  if (i.quantity) return Math.round(i.quantity * 10) / 10 + unit
  return ''
}
