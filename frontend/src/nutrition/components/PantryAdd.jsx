// Putting stock into the pantry: one food ("Add stock"), or a whole shop at once ("I bought
// these"). A food can be added with an amount, or just as "have it": ok / low / out is enough.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import DateField from '../../components/DateField.jsx'
import Icon from '../../components/Icon.jsx'
import { MenuButton, NumberField } from '../../components/ui.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { Field, LOCATIONS, errText, locationLabel, notify, todayISO, unitOptions, unitsFor } from '../plan-kit.jsx'
import { pickFood } from './FoodPicker.jsx'

export function LocationChips({ value, onChange, label }) {
  return <div className="chips wrap" role="group" aria-label={label || nt('Keep it in')}>
    {LOCATIONS.map(l => <button key={l} className={'chip' + (value === l ? ' on' : '')} aria-pressed={value === l} onClick={() => onChange(l)}>{locationLabel(l)}</button>)}
  </div>
}

function AddOne({ food, onDone, shut }) {
  const [track, setTrack] = useState(false)
  const [qty, setQty] = useState(1)
  const [unit, setUnit] = useState(unitsFor(food).includes('package') ? 'package' : unitsFor(food)[0])
  const [location, setLocation] = useState('fridge')
  const [expires, setExpires] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const save = async () => {
    setBusy(true); setError(null)
    try {
      await rpc('pantry.save', { item: { foodId: food.id, location, quantity: track ? qty : null, unit, state: 'ok', purchased: todayISO(), expires: expires || null } })
      notify(nt('{0} added to the pantry.', food.name))
      shut(); onDone?.()
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('Add {0}', food.name)}</h3>
    <div className="chips wrap" role="group" aria-label={nt('How much')}>
      <button className={'chip' + (!track ? ' on' : '')} aria-pressed={!track} onClick={() => setTrack(false)}>{nt('Just have it')}</button>
      <button className={'chip' + (track ? ' on' : '')} aria-pressed={track} onClick={() => setTrack(true)}>{nt('An amount')}</button>
    </div>
    {track && <div className="nu-pl-inline">
      <NumberField className="field" value={qty} aria-label={nt('Quantity')} onChange={setQty} />
      <MenuButton title={nt('Unit')} value={unit} options={unitOptions(unitsFor(food))} onChange={setUnit} />
    </div>}
    <Field label={nt('Keep it in')} group><LocationChips value={location} onChange={setLocation} /></Field>
    <Field label={nt('Use by (optional)')} group>
      <div className="nu-pl-inline">
        <DateField value={expires} onChange={setExpires} label={nt('Use by')} />
        {expires && <button className="btn sm plain" onClick={() => setExpires('')}>{nt('Clear')}</button>}
      </div>
    </Field>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={busy || (track && !(qty > 0))} onClick={save}>{busy ? nt('Saving...') : nt('Add to pantry')}</button>
    </div>
  </div>
}

export async function openAddStock(onDone) {
  const food = await pickFood({ title: nt('What did you get?') })
  if (food) useUI.getState().openSheet(shut => <AddOne food={food} onDone={onDone} shut={shut} />)
}

function Bought({ onDone, shut }) {
  const [rows, setRows] = useState([])
  const [location, setLocation] = useState('fridge')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const patch = (n, p) => setRows(rs => rs.map((r, i) => (i === n ? { ...r, ...p } : r)))
  const add = async () => {
    const food = await pickFood({ title: nt('Add to this shop') })
    if (food) setRows(rs => [...rs, { food, quantity: null, unit: unitsFor(food).includes('package') ? 'package' : unitsFor(food)[0], location }])
  }
  const save = async () => {
    setBusy(true); setError(null)
    try {
      await rpc('pantry.add', { items: rows.map(r => ({ foodId: r.food.id, quantity: r.quantity || undefined, unit: r.unit, location: r.location, purchased: todayISO() })) })
      notify(rows.length === 1 ? nt('1 item added to the pantry.') : nt('{0} items added to the pantry.', rows.length))
      shut(); onDone?.()
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('I bought these')}</h3>
    <p className="muted small">{nt('Add what you got. Leave the amount empty to just note that you have it.')}</p>
    <Field label={nt('New items go in')} group><LocationChips value={location} onChange={setLocation} label={nt('New items go in')} /></Field>
    <ul className="nu-pl-plain">
      {rows.map((r, n) => <li key={n} className="nu-pl-ing">
        <div className="nu-pl-ing-h"><span className="nu-pl-ing-name">{r.food.name}</span>
          <button className="iconbtn" aria-label={nt('Remove {0}', r.food.name)} onClick={() => setRows(rs => rs.filter((_, i) => i !== n))}><Icon name="xmark" /></button></div>
        <div className="nu-pl-ing-q">
          <NumberField className="field" nullable value={r.quantity} aria-label={nt('Quantity of {0}', r.food.name)} onChange={quantity => patch(n, { quantity })} />
          <MenuButton title={nt('Unit of {0}', r.food.name)} value={r.unit} options={unitOptions(unitsFor(r.food))} onChange={unit => patch(n, { unit })} />
          <MenuButton title={nt('Where {0} goes', r.food.name)} value={r.location} options={LOCATIONS.map(l => ({ value: l, label: locationLabel(l) }))} onChange={l => patch(n, { location: l })} />
        </div>
      </li>)}
    </ul>
    <button className="btn" onClick={add}><Icon name="plus" /> {nt('Add a food')}</button>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={busy || !rows.length} onClick={save}>{busy ? nt('Saving...') : rows.length ? nt('Add {0} to the pantry', rows.length) : nt('Add to the pantry')}</button>
    </div>
  </div>
}

export function openBought(onDone) {
  useUI.getState().openSheet(shut => <Bought onDone={onDone} shut={shut} />)
}
