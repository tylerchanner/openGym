// Edit one diary line: how much, which meal, which day, or delete it (or the whole group it was
// logged with). The server recomputes the totals from the entry's own snapshot of the food, so a
// food edited since changes nothing here.
import { useEffect, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import DateField from '../../components/DateField.jsx'
import { MenuButton } from '../../components/ui.jsx'
import { confirmSheet } from '../../sheets.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { defaultChoice, diaryChanged, mealName, msg, toItem, unitOptions } from '../util.js'
import Macros from './Macros.jsx'
import QtyRow from './QtyRow.jsx'

export function openEntryEdit(entry, { meals, groupCount = 1 } = {}) {
  return useUI.getState().openSheet(close => <EntryEdit entry={entry} meals={meals} groupCount={groupCount} close={close} />)
}

/** The unit choice an entry was logged with, as well as its own fields say. */
export function choiceOf(entry, food) {
  const opts = unitOptions(food)
  const qty = Number(entry.quantity) > 0 ? Number(entry.quantity) : 1
  if (entry.unit === 'serving') {
    const label = String(entry.portionLabel || '').toLowerCase()
    const s = opts.find(o => o.unit === 'serving' && label.includes(String(o.label).toLowerCase()))
    if (s) return { key: s.key, qty }
  }
  if (entry.unit === 'package' && opts.some(o => o.key === 'pkg')) return { key: 'pkg', qty }
  const grams = entry.unit === 'g' || entry.unit === 'ml' ? qty : Number(entry.amount) > 0 ? Number(entry.amount) : null
  return grams ? { key: 'base', qty: grams } : defaultChoice(food)
}

function EntryEdit({ entry, meals, groupCount, close }) {
  const editable = !!entry.per100
  const [food, setFood] = useState(() => editable ? { id: entry.foodId, name: entry.name, basis: 'g', per100: entry.per100, servings: [] } : null)
  const [choice, setChoice] = useState(() => editable ? choiceOf(entry, { basis: 'g', servings: [] }) : null)
  const [touched, setTouched] = useState(false)
  const [meal, setMeal] = useState(entry.meal)
  const [date, setDate] = useState(entry.date)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!editable || !entry.foodId) return
    let live = true
    rpc('foods.get', { id: entry.foodId }).then(f => {
      if (!live) return
      const pseudo = { ...f, per100: entry.per100 }   // the entry's own snapshot, not today's values
      setFood(pseudo)
      setChoice(c => touched ? c : choiceOf(entry, pseudo))
    }, () => {})   // a deleted food: the snapshot still edits in g or ml
    return () => { live = false }
  }, [entry.id])

  const save = async () => {
    setBusy(true); setError(null)
    try {
      const args = { id: entry.id }
      if (editable && touched && choice) { const i = toItem(food, choice); args.quantity = i.quantity; args.unit = i.unit; if (i.servingId) args.servingId = i.servingId }
      if (meal !== entry.meal) args.meal = meal
      if (date !== entry.date) args.date = date
      await rpc('diary.update', args)
      diaryChanged(); close()
    } catch (e) { setError(msg(e)); setBusy(false) }
  }
  const remove = group => confirmSheet({
    title: group ? nt('Delete all {0} items?', groupCount) : nt('Delete {0}?', entry.name),
    message: group ? nt('Everything logged together with this item is removed from your diary.') : nt('It is removed from your diary.'),
    confirmText: nt('Delete'), danger: true,
    onConfirm: async () => {
      try { await rpc('diary.delete', group ? { groupId: entry.groupId } : { id: entry.id }); diaryChanged(); useUI.getState().toast(nt('Deleted')) }
      catch (e) { useUI.getState().toast(msg(e)) }
    },
  })
  const mealOpts = (meals || []).filter(m => m.on || m.id === meal).map(m => ({ value: m.id, label: m.name }))

  return <div className="sheet-body">
    <div className="sheet-title">{entry.name}{entry.brand && <span className="muted small"> {entry.brand}</span>}</div>
    <div className="small muted nu-edit-now">{entry.portionLabel} · <Macros totals={entry.totals} /></div>
    {entry.estimated && <p className="nu-note small">{nt('This is an estimate, not a measured or labelled value.')}</p>}
    {error && <div className="nu-error" role="alert">{error}</div>}
    {editable && choice && <QtyRow food={food} value={choice} onChange={c => { setChoice(c); setTouched(true) }} />}
    {!editable && <p className="muted small">{nt('This item has no food behind it, so its amount cannot be changed. Move it to another meal or day, or delete it and add it again.')}</p>}
    <div className="nu-edit-row">
      <MenuButton title={nt('Meal')} value={meal} options={mealOpts.length ? mealOpts : [{ value: meal, label: mealName(meals, meal) }]} onChange={setMeal} />
      <DateField compact value={date} onChange={setDate} label={nt('Day')} />
    </div>
    <button className="btn primary" onClick={save} disabled={busy}>{nt('Save')}</button>
    <button className="btn danger" onClick={() => { close(); remove(false) }}>{nt('Delete this item')}</button>
    {groupCount > 1 && <button className="btn danger" onClick={() => { close(); remove(true) }}>{nt('Delete all {0} logged together', groupCount)}</button>}
    <button className="btn plain" onClick={close}>{nt('Cancel')}</button>
  </div>
}
