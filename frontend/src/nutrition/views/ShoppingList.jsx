// One shopping list, made for a phone in a shop and one hand: big rows, one tap ticks, ticked
// items sink into a collapsed "In the trolley" section, and the total is what is still to buy.
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { Segmented, Switch, TextField } from '../../components/ui.jsx'
import { useUI } from '../../store/useUI.js'
import { pickFood } from '../components/FoodPicker.jsx'
import { LocationChips } from '../components/PantryAdd.jsx'
import { openMenu, planConfirm } from '../components/PlanSheets.jsx'
import ShoppingRow, { openShoppingEdit } from '../components/ShoppingRow.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { groupItems, remainingCost } from '../plan-shopping.js'
import { Empty, ErrorLine, Field, Loading, attempt, errText, fail, fmt, money, notify, useRpcData, useSettings } from '../plan-kit.jsx'

const coveredKey = id => 'nu-covered-' + id
const readCovered = id => { try { return JSON.parse(sessionStorage.getItem(coveredKey(id)) || '[]') } catch { return [] } }

/** Rename the list, or make it reusable (kept and unticked each week) or not. */
function ListSettings({ list, onSaved, shut }) {
  const [name, setName] = useState(list.name)
  const [reusable, setReusable] = useState(!!list.reusable)
  const [error, setError] = useState(null)
  const save = async () => {
    try { onSaved(await rpc('shopping.save', { list: { id: list.id, name: name.trim(), reusable } })); shut() } catch (e) { setError(errText(e)) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('Rename or change this list')}</h3>
    <Field label={nt('Name')}><TextField value={name} onChange={e => setName(e.target.value)} /></Field>
    <div className="nu-pl-switch"><span>{nt('Reusable (keep it and untick it each week)')}</span><Switch aria-label={nt('Reusable list')} checked={reusable} onChange={setReusable} /></div>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions"><button className="btn plain" onClick={shut}>{nt('Cancel')}</button><button className="btn primary" disabled={!name.trim()} onClick={save}>{nt('Save')}</button></div>
  </div>
}

function ToPantry({ ids, listId, onDone, shut }) {
  const [location, setLocation] = useState('fridge')
  const [error, setError] = useState(null)
  const go = async () => {
    try {
      const r = await rpc('shopping.toPantry', { listId, itemIds: ids, location })
      notify(nt('{0} items added to the pantry.', r?.length ?? ids.length)); shut(); onDone()
    } catch (e) { setError(errText(e)) }
  }
  return <div className="nu-pl-sheet">
    <h3>{ids.length === 1 ? nt('Add 1 ticked item to the pantry') : nt('Add {0} ticked items to the pantry', ids.length)}</h3>
    <p className="muted small">{nt('They go in as "have it". Open the pantry to add amounts or use-by dates.')}</p>
    <LocationChips value={location} onChange={setLocation} label={nt('Put them in')} />
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions"><button className="btn plain" onClick={shut}>{nt('Cancel')}</button><button className="btn primary" onClick={go}>{nt('Add to pantry')}</button></div>
  </div>
}

export default function ShoppingList() {
  const { id } = useParams()
  const nav = useNavigate()
  const loc = useLocation()
  const { currency } = useSettings()
  const r = useRpcData('shopping.get', { id })
  const list = r.data
  const [mode, setMode] = useState('shop')
  const [trolley, setTrolley] = useState(false)
  const [pantryOpen, setPantryOpen] = useState(false)
  const [text, setText] = useState('')
  const [covered] = useState(() => loc.state?.covered || readCovered(id))
  const problems = loc.state?.problems || []
  useEffect(() => {
    if (loc.state?.covered) { try { sessionStorage.setItem(coveredKey(id), JSON.stringify(loc.state.covered)) } catch { /* private mode */ } }
  }, [id, loc.state])

  const items = list?.items || []
  const groups = useMemo(() => groupItems(items, mode), [items, mode])
  const done = items.filter(i => i.checked)
  const cost = remainingCost(items)
  const patch = (itemId, p) => r.setData(l => ({ ...l, items: l.items.map(i => (i.id === itemId ? { ...i, ...p } : i)) }))

  const toggle = async item => {
    const checked = !item.checked
    patch(item.id, { checked })
    try { await rpc('shopping.item', { item: { ...item, checked } }) } catch (e) { patch(item.id, { checked: item.checked }); fail(e) }
  }
  const add = async item => {
    const saved = await attempt(() => rpc('shopping.item', { item: { listId: id, packs: 1, ...item } }))
    if (saved) r.setData(l => ({ ...l, items: [...l.items, saved] }))
    return !!saved
  }
  const addText = async () => { const name = text.trim(); if (name && await add({ name })) setText('') }
  const addFood = async () => {
    const f = await pickFood({ title: nt('Add to the list') })
    if (f) add({ foodId: f.id, name: f.name, category: f.category || undefined, retailer: f.retailer || undefined, price: f.price ?? undefined })
  }
  const untickAll = async () => {
    r.setData(l => ({ ...l, items: l.items.map(i => ({ ...i, checked: false })) }))
    try { await Promise.all(done.map(i => rpc('shopping.item', { item: { ...i, checked: false } }))) } catch (e) { fail(e); r.reload() }
  }
  const removeList = async () => {
    if (!await planConfirm({ title: nt('Delete {0}?', list.name), message: nt('The list and its items are deleted.'), confirmText: nt('Delete'), danger: true })) return
    if (await attempt(() => rpc('shopping.delete', { id })) !== undefined) nav('/food/shopping', { replace: true })
  }
  const edit = item => openShoppingEdit(item, r.reload)

  const back = <button className="iconbtn" aria-label={nt('Back to shopping lists')} onClick={() => nav('/food/shopping')}><Icon name="chevronLeft" /></button>
  return <div className="narrow nu-pl-page nu-pl-shopping">
    <div className="hdr">
      {back}
      <div style={{ flex: 1 }}><h1>{list?.name || nt('Shopping list')}</h1>
        {list && <div className="sub">{cost.count === 1 ? nt('1 left to buy') : nt('{0} left to buy', cost.count)}</div>}</div>
      {list && <button className="iconbtn" aria-label={nt('List options')} onClick={() => openMenu({
        title: list.name,
        items: [{ label: nt('Rename or change this list'), onClick: () => useUI.getState().openSheet(shut => <ListSettings list={list} onSaved={r.setData} shut={shut} />) },
          done.length && { label: nt('Untick everything'), onClick: untickAll }, { label: nt('Delete this list'), danger: true, onClick: removeList }],
      })}><Icon name="more" /></button>}
    </div>
    <ErrorLine error={r.error} onRetry={r.reload} />
    {r.loading && !list && <Loading what={nt('Loading the list...')} />}
    {list && <>
      <div className="nu-pl-addbar">
        <TextField value={text} placeholder={nt('Add an item')} aria-label={nt('Add an item')} enterKeyHint="done"
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addText() }} />
        <button className="btn sm primary" disabled={!text.trim()} onClick={addText}>{nt('Add')}</button>
        <button className="btn sm" onClick={addFood}>{nt('From foods')}</button>
      </div>
      {problems.length > 0 && <div className="nu-pl-problems" role="note"><b>{nt('Some things could not be worked out')}</b>
        <ul>{problems.map((p, i) => <li key={i}>{p.name ? p.name + ': ' : ''}{p.error}</li>)}</ul></div>}
      <div className="nu-pl-groupmode"><Segmented value={mode} onChange={setMode} options={[{ value: 'shop', label: nt('By shop') }, { value: 'aisle', label: nt('By aisle') }]} /></div>
      {!items.length && <Empty>{nt('This list is empty. Add an item above.')}</Empty>}
      {groups.map(g => <section key={g.key} className="nu-pl-group" aria-label={g.title}>
        <h2>{g.title}</h2>
        {g.sub.map(s => <div key={s.key}>
          {s.title && <h3>{s.title}</h3>}
          <ul className="nu-pl-plain">{s.rows.map(i => <ShoppingRow key={i.id} item={i} currency={currency} onToggle={toggle} onEdit={edit} />)}</ul>
        </div>)}
      </section>)}
      {items.length > 0 && !groups.length && <Empty>{nt('Everything is in the trolley.')}</Empty>}
      {cost.count > 0 && cost.total > 0 && <div className="nu-pl-total-bar" aria-live="polite">
        <span>{nt('Still to buy')}</span><b>{money(cost.total, currency)}</b>
        {cost.unknown > 0 && <span className="muted small">{nt('{0} without a price', fmt(cost.unknown))}</span>}
      </div>}

      {done.length > 0 && <section className="nu-pl-group nu-pl-trolley">
        <button className="nu-pl-fold" aria-expanded={trolley} onClick={() => setTrolley(!trolley)}>
          <Icon name={trolley ? 'chevronDown' : 'chevronRight'} /> {nt('In the trolley')} <span className="muted">{done.length}</span>
        </button>
        {trolley && <ul className="nu-pl-plain">{done.map(i => <ShoppingRow key={i.id} item={i} currency={currency} onToggle={toggle} onEdit={edit} />)}</ul>}
        <button className="btn" onClick={() => useUI.getState().openSheet(shut => <ToPantry ids={done.map(i => i.id)} listId={id} shut={shut} onDone={r.reload} />)}>
          {nt('Add ticked items to the pantry')}
        </button>
      </section>}

      {covered.length > 0 && <section className="nu-pl-group">
        <button className="nu-pl-fold" aria-expanded={pantryOpen} onClick={() => setPantryOpen(!pantryOpen)}>
          <Icon name={pantryOpen ? 'chevronDown' : 'chevronRight'} /> {nt('Already in your pantry')} <span className="muted">{covered.length}</span>
        </button>
        {pantryOpen && <ul className="nu-pl-plain small">
          {covered.map((c, i) => <li key={c.foodId || i} className="nu-pl-covered">{c.name}<span className="muted"> {nt('have {0} {2}, need {1}', fmt(c.have), fmt(c.need), c.unit || '')}</span></li>)}
        </ul>}
      </section>}
    </>}
  </div>
}
