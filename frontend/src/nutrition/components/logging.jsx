// Logging food and what comes after it, shared by Quick add, the barcode and label sheets and the
// assistant: one diary.add, a toast with Undo, and (stock mode "ask") the proposed pantry deductions.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { sum } from '../../../../api/nutrition/core/nutrients.js'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { diaryChanged, msg, stockAmount } from '../util.js'
import { kcalText } from './Macros.jsx'

const toast = (m, o) => useUI.getState().toast(m, o)

/** Remove everything one logging action added (the toast's Undo). */
export async function undoGroup(groupId) {
  try {
    await rpc('diary.delete', { groupId })
    diaryChanged()
    toast(nt('Removed'))
  } catch (e) { toast(msg(e)) }
}

/**
 * Log items into one meal and tell the person, with Undo. `where` is the meal's name for the toast.
 * Rejects with the server's message; the caller shows it where the person is looking.
 */
export async function logItems({ date, meal, items, source, where, stock }) {
  const r = await rpc('diary.add', { date, meal, items, ...(source ? { source } : {}), ...(stock ? { stock } : {}) })
  diaryChanged()
  const total = sum((r.entries || []).map(e => e.totals))
  toast(where ? nt('Logged to {0}: {1}', where, kcalText(total)) : nt('Logged: {0}', kcalText(total)),
    { action: nt('Undo'), onAction: () => undoGroup(r.groupId) })
  offerStock(r)
  return r
}

/** After any diary.add (or plan.log): when the server proposed pantry deductions (stock mode "ask"), ask. */
export function offerStock(r) {
  if (r?.stock?.proposed?.length) openStockConfirm(r.stock.proposed)
}

/** After a copy (a day, a meal, a template): the same toast and Undo. */
export function copied(r, text) {
  diaryChanged()
  toast(text, { action: nt('Undo'), onAction: () => undoGroup(r.groupId) })
}

// ---- stock: "ask" mode proposes pantry deductions, the person confirms or skips

/**
 * The server's proposals (one per food: { diaryId | preparedId, name, amount, deductions: [{ pantryId, delta }] })
 * as stock.apply calls: it takes one diary entry or prepared batch at a time.
 */
export function groupProposals(proposed) {
  const by = new Map()
  for (const p of proposed) {
    const key = p.diaryId ? 'diaryId' : 'preparedId'
    const k = key + p[key]
    if (!by.has(k)) by.set(k, { [key]: p[key], deductions: [] })
    by.get(k).deductions.push(...p.deductions.map(({ pantryId, delta }) => ({ pantryId, delta })))
  }
  return [...by.values()]
}

export function openStockConfirm(proposed) {
  useUI.getState().openSheet(close => <StockConfirm proposed={proposed} close={close} />)
}

export function StockConfirm({ proposed, close }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const apply = async () => {
    setBusy(true); setError(null)
    try {
      for (const g of groupProposals(proposed)) await rpc('stock.apply', g)
      toast(nt('Pantry updated'))
      close()
    } catch (e) { setError(msg(e)); setBusy(false) }
  }
  return <div className="sheet-body">
    <div className="sheet-title">{nt('Take this from your pantry?')}</div>
    <ul className="nu-list">
      {proposed.map((p, i) => <li key={i} className="nu-row nu-row-static">
        <span className="nu-row-main"><span className="nu-row-title">{p.name}</span></span>
        <span className="muted">{stockAmount(p)}</span>
      </li>)}
    </ul>
    {error && <div className="nu-error" role="alert">{error}</div>}
    <button className="btn primary" onClick={apply} disabled={busy}>{nt('Update pantry')}</button>
    <button className="btn plain" onClick={close} disabled={busy}>{nt('Skip')}</button>
  </div>
}
