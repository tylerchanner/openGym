// One line of a shopping list. Built for a thumb in a shop: the whole row is the tick, and
// editing is its own button at the end.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import Icon from '../../components/Icon.jsx'
import { NumberField, Stepper, TextField } from '../../components/ui.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { maybeHave, packText } from '../plan-shopping.js'
import { Field, errText, money } from '../plan-kit.jsx'
import { planConfirm } from './PlanSheets.jsx'

export default function ShoppingRow({ item, currency, onToggle, onEdit }) {
  const sub = packText(item)
  return <li className={'nu-pl-shop' + (item.checked ? ' done' : '')}>
    <button className="nu-pl-shop-main" role="checkbox" aria-checked={!!item.checked} onClick={() => onToggle(item)}>
      <span className="nu-pl-tick" aria-hidden="true">{item.checked && <Icon name="check" />}</span>
      <span className="nu-pl-row-main">
        <span className="nu-pl-title">{item.name}</span>
        {(sub || maybeHave(item)) && <span className="small muted">
          {sub}{maybeHave(item) && <span className="nu-pl-badge warn">{nt('Maybe have')}</span>}
        </span>}
        {item.note && !maybeHave(item) && <span className="small muted">{item.note}</span>}
      </span>
      {item.price != null && <span className="nu-pl-price">{money(item.price, currency)}</span>}
    </button>
    <button className="iconbtn" aria-label={nt('Edit {0}', item.name)} onClick={() => onEdit(item)}><Icon name="pencil" /></button>
  </li>
}

function EditSheet({ item, onSaved, shut }) {
  const [v, setV] = useState({ name: item.name || '', packs: item.packs ?? 1, quantity: item.quantity ?? null, unit: item.unit || '', retailer: item.retailer || '', category: item.category || '', price: item.price ?? null, note: item.note || '' })
  const [error, setError] = useState(null)
  const set = p => setV(x => ({ ...x, ...p }))
  const run = async fn => { try { await fn(); onSaved(); shut() } catch (e) { setError(errText(e)) } }
  return <div className="nu-pl-sheet">
    <h3>{nt('Edit item')}</h3>
    <Field label={nt('Name')}><TextField value={v.name} onChange={e => set({ name: e.target.value })} /></Field>
    <Field label={nt('Packs')} group><Stepper value={v.packs} min={0} step={1} decimal={false} ariaLabel={nt('packs')} onChange={packs => set({ packs })} /></Field>
    <div className="nu-pl-cols">
      <Field label={nt('Amount')}><NumberField className="field" nullable value={v.quantity} onChange={quantity => set({ quantity })} /></Field>
      <Field label={nt('Unit')}><TextField value={v.unit} placeholder="g" onChange={e => set({ unit: e.target.value })} /></Field>
    </div>
    <div className="nu-pl-cols">
      <Field label={nt('Shop')}><TextField value={v.retailer} onChange={e => set({ retailer: e.target.value })} /></Field>
      <Field label={nt('Aisle')}><TextField value={v.category} onChange={e => set({ category: e.target.value })} /></Field>
    </div>
    <Field label={nt('Price')}><NumberField className="field" nullable value={v.price} onChange={price => set({ price })} /></Field>
    <Field label={nt('Note')}><TextField value={v.note} onChange={e => set({ note: e.target.value })} /></Field>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions wrap">
      <button className="btn plain danger" onClick={async () => { if (await planConfirm({ title: nt('Remove {0}?', item.name), confirmText: nt('Remove'), danger: true })) run(() => rpc('shopping.removeItem', { id: item.id })) }}>{nt('Remove')}</button>
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={!v.name.trim()} onClick={() => run(() => rpc('shopping.item', { item: { ...item, ...v, name: v.name.trim() } }))}>{nt('Save')}</button>
    </div>
  </div>
}

export function openShoppingEdit(item, onSaved) {
  useUI.getState().openSheet(shut => <EditSheet item={item} onSaved={onSaved} shut={shut} />)
}
