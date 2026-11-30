// One suggestion: what it gives per serving, why it was picked, what is missing, and what you can
// do with it (log it, plan it, open it, put the missing things on a shopping list).
import { useState } from 'react'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { attempt, fmt, goto, notify } from '../plan-kit.jsx'
import { askWhen } from './PlanWhen.jsx'
import { pickShoppingList } from './ShoppingPick.jsx'
import Macros from './Macros.jsx'
import { offerStock } from './logging.jsx'

export default function SuggestCard({ s, date, meal, mealLabel, onClose }) {
  const [logged, setLogged] = useState(false)
  const prepared = s.kind === 'prepared'
  const ref = prepared ? { preparedId: s.id } : { recipeId: s.id }
  const log = async () => {
    const item = prepared ? { preparedId: s.id, portions: 1 } : { recipeId: s.id, servings: 1 }
    const r = await attempt(() => rpc('diary.add', { date, meal, items: [item], source: 'manual' }))
    if (r) { setLogged(true); notify(nt('Logged {0} to {1}.', s.name, mealLabel)); offerStock(r) }
  }
  const plan = async () => {
    const when = await askWhen({ title: nt('Plan {0}', s.name), date, meal, confirm: nt('Add to plan'), note: nt('Planning does not log it.') })
    if (when && await attempt(() => rpc('plan.save', { entry: { ...when, ...ref, quantity: 1, unit: 'serving' } }))) notify(nt('Planned.'))
  }
  const shop = async () => {
    const listId = await pickShoppingList({ title: nt('Add the missing foods to') })
    if (!listId) return
    let n = 0
    for (const m of s.missing || []) {
      if (!await attempt(() => rpc('shopping.item', { item: { listId, foodId: m.foodId, name: m.name, packs: 1 } }))) break
      n++
    }
    if (n) notify(n === 1 ? nt('1 item added to your list.') : nt('{0} items added to your list.', n))
  }
  return <li className="nu-pl-card nu-pl-sugg">
    <div className="nu-pl-row-main">
      <span className="nu-pl-title">{s.name}</span>
      <span className="small"><Macros totals={s.perServing} /> <span className="muted">{prepared ? nt('per portion') : nt('per serving')}{s.minutes ? ' · ' + nt('{0} min', s.minutes) : ''}</span></span>
      {s.reasons?.length > 0 && <span className="muted small">{s.reasons.join(' · ')}</span>}
      {s.expiring?.length > 0 && <span className="nu-pl-flag warn small">{nt('Uses up: {0}', s.expiring.join(', '))}</span>}
      {s.missing?.length > 0 && <span className="small">{nt('You need: {0}', s.missing.map(m => m.name).join(', '))}</span>}
    </div>
    <div className="nu-pl-actions wrap">
      <button className="btn sm primary" disabled={logged} onClick={log}>{logged ? nt('Logged') : prepared ? nt('Log a portion') : nt('Log a serving')}</button>
      <button className="btn sm" onClick={plan}>{nt('Plan it')}</button>
      {!prepared && <button className="btn sm" onClick={() => { onClose(); goto('recipes/' + s.id) }}>{nt('Open recipe')}</button>}
      {s.missing?.length > 0 && <button className="btn sm" onClick={shop}>{nt('Add missing to shopping list')}</button>}
    </div>
  </li>
}

export const remainingText = r => {
  const parts = []
  if (r?.kcal != null) parts.push(nt('{0} kcal', fmt(r.kcal)))
  if (r?.protein != null) parts.push(nt('{0} g protein', fmt(r.protein)))
  return parts.join(', ')
}
