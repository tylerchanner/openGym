// Your shopping lists: open one, start one, build one from the meal plan, or add the things you
// buy all the time in one tap.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import DateField from '../../components/DateField.jsx'
import { Switch, TextField } from '../../components/ui.jsx'
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import { planConfirm } from '../components/PlanSheets.jsx'
import { pickShoppingList } from '../components/ShoppingPick.jsx'
import { useUI } from '../../store/useUI.js'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { Block, Empty, ErrorLine, Field, Loading, addDays, attempt, errText, mondayOf, notify, todayISO, useRpcData } from '../plan-kit.jsx'

export const itemCount = l => l.itemCount ?? l.count ?? l.items?.length ?? null

function NewList({ onCreated, shut }) {
  const [name, setName] = useState('')
  const [reusable, setReusable] = useState(false)
  const [error, setError] = useState(null)
  const go = async () => {
    try { const l = await rpc('shopping.save', { list: { name: name.trim() || nt('Shopping'), reusable } }); shut(); onCreated(l) } catch (e) { setError(errText(e)) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('New shopping list')}</h3>
    <Field label={nt('Name')}><TextField value={name} placeholder={nt('Weekly shop')} onChange={e => setName(e.target.value)} /></Field>
    <div className="nu-pl-switch"><span>{nt('Reusable (keep it and untick it each week)')}</span><Switch aria-label={nt('Reusable list')} checked={reusable} onChange={setReusable} /></div>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions"><button className="btn plain" onClick={shut}>{nt('Cancel')}</button><button className="btn primary" onClick={go}>{nt('Create')}</button></div>
  </div>
}

export default function Shopping() {
  const nav = useNavigate()
  const lists = useRpcData('shopping.lists', {})
  const frequent = useRpcData('shopping.frequent', {})
  const [from, setFrom] = useState(() => mondayOf(todayISO()))
  const [to, setTo] = useState(() => addDays(mondayOf(todayISO()), 6))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [target, setTarget] = useState(null)
  const all = lists.data || []
  const targetId = target && all.some(l => l.id === target) ? target : all[0]?.id

  const generate = async () => {
    setBusy(true); setError(null)
    try {
      const r = await rpc('shopping.generate', { from, to })
      nav('/food/shopping/' + r.list.id, { state: { covered: r.covered || [], problems: r.problems || [] } })
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  const quick = async f => {
    const id = targetId || await pickShoppingList({ title: nt('Add {0} to which list?', f.name) })
    if (!id) return
    if (await attempt(() => rpc('shopping.item', { item: { listId: id, foodId: f.foodId || undefined, name: f.name, packs: 1 } })) !== undefined) {
      notify(nt('{0} added.', f.name)); lists.reload()
    }
  }
  const remove = async l => {
    if (!await planConfirm({ title: nt('Delete {0}?', l.name), message: nt('The list and its items are deleted.'), confirmText: nt('Delete'), danger: true })) return
    if (await attempt(() => rpc('shopping.delete', { id: l.id })) !== undefined) lists.reload()
  }
  return <div className="narrow nu-pl-page">
    <FoodHeader title={nt('Shopping')}
      actions={<button className="btn primary sm" onClick={() => useUI.getState().openSheet(shut => <NewList shut={shut} onCreated={l => nav('/food/shopping/' + l.id)} />)}><Icon name="plus" /> {nt('New')}</button>} />
    <SectionNav />
    <ErrorLine error={lists.error} onRetry={lists.reload} />
    {lists.loading && !lists.data && <Loading what={nt('Loading your lists...')} />}
    {lists.data && !all.length && <Empty>{nt('No lists yet. Start one, or build one from your meal plan.')}</Empty>}
    <ul className="nu-pl-plain">
      {all.map(l => <li key={l.id} className="nu-pl-listrow">
        <button className="nu-pl-card nu-pl-tap" onClick={() => nav('/food/shopping/' + l.id)}>
          <span className="nu-pl-row-main">
            <span className="nu-pl-title">{l.name}</span>
            <span className="muted small">{itemCount(l) != null ? (itemCount(l) === 1 ? nt('1 item') : nt('{0} items', itemCount(l))) : ''}{l.reusable ? (itemCount(l) != null ? ' · ' : '') + nt('reusable') : ''}</span>
          </span>
          <Icon name="chevronRight" />
        </button>
        <button className="iconbtn" aria-label={nt('Delete {0}', l.name)} onClick={() => remove(l)}><Icon name="trash" /></button>
      </li>)}
    </ul>

    <Block title={nt('From the meal plan')}>
      <p className="muted small">{nt('Makes a list of what the planned recipes and foods need, less what you already have in the pantry.')}</p>
      <div className="nu-pl-cols">
        <Field label={nt('From')} group><DateField value={from} max={to} onChange={setFrom} label={nt('From')} /></Field>
        <Field label={nt('To')} group><DateField value={to} min={from} onChange={setTo} label={nt('To')} /></Field>
      </div>
      <ErrorLine error={error} />
      <button className="btn primary" disabled={busy} onClick={generate}>{busy ? nt('Working it out...') : nt('Make a list')}</button>
    </Block>

    <Block title={nt('Buy often')}>
      {frequent.error && <ErrorLine error={frequent.error} onRetry={frequent.reload} />}
      {frequent.data && !frequent.data.length && <p className="muted small">{nt('Things you add to lists often will show up here.')}</p>}
      {all.length > 1 && frequent.data?.length > 0 && <div className="chips wrap" role="group" aria-label={nt('Add to list')}>
        {all.map(l => <button key={l.id} className={'chip' + (l.id === targetId ? ' on' : '')} aria-pressed={l.id === targetId} onClick={() => setTarget(l.id)}>{l.name}</button>)}
      </div>}
      <div className="chips wrap">
        {(frequent.data || []).map(f => <button key={f.foodId || f.name} className="chip" onClick={() => quick(f)}>
          <Icon name="plus" /> {f.name}{f.times > 1 ? <span className="muted"> {f.times}x</span> : null}
        </button>)}
      </div>
    </Block>
  </div>
}
