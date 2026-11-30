// One pantry row (a batch of a food) and everything you can do to it. Stock does not have to be
// exact: a row without a quantity is just ok / low / out and shows that, never a made-up number.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import DateField from '../../components/DateField.jsx'
import Icon from '../../components/Icon.jsx'
import { NumberField, Stepper, TextField } from '../../components/ui.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { Field, STATE_LABEL, errText, expiryInfo, locationLabel, notify, qtyText, showDate, todayISO } from '../plan-kit.jsx'
import { LocationChips } from './PantryAdd.jsx'
import { planConfirm } from './PlanSheets.jsx'

const STEP = { g: 50, ml: 50, kg: 0.1, l: 0.1 }

/** pantry.save wants the whole row; this is the row as the server sent it, with a change. */
const payload = (item, p = {}) => {
  const { food: _f, createdAt: _c, updatedAt: _u, ...rest } = item
  return { ...rest, ...p }
}

export function BatchRow({ item, onOpen, today }) {
  const tracked = item.quantity != null
  const exp = expiryInfo(item.expires, today)
  const state = STATE_LABEL()[item.state] || item.state
  return <li>
    <button className="nu-pl-card nu-pl-tap" onClick={() => onOpen(item)}>
      <span className="nu-pl-row-main">
        <span className="nu-pl-title">{item.food?.name || nt('A food')}{item.food?.brand && <span className="muted small"> {item.food.brand}</span>}</span>
        <span className="small">
          {tracked ? <b>{qtyText(item.quantity, item.unit)}</b> : <b>{state}</b>}
          {tracked && item.state !== 'ok' && <span className={'nu-pl-badge ' + (item.state === 'out' ? 'bad' : 'warn')}>{state}</span>}
        </span>
        <span className="nu-pl-meta small">
          {exp && <span className={'nu-pl-flag ' + exp.tone}>{exp.text}</span>}
          {item.opened && <span className="muted">{nt('Opened {0}', showDate(item.opened))}</span>}
        </span>
      </span>
      <Icon name="chevronRight" />
    </button>
  </li>
}

function Batch({ item, onChanged, shut }) {
  const [qty, setQty] = useState(item.quantity)
  const [use, setUse] = useState(null)
  const [expires, setExpires] = useState(item.expires || '')
  const [notes, setNotes] = useState(item.notes || '')
  const [minLevel, setMinLevel] = useState(item.minLevel)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const tracked = item.quantity != null
  const name = item.food?.name || nt('this food')
  const run = async (fn, msg) => {
    setBusy(true); setError(null)
    try { await fn(); if (msg) notify(msg); onChanged(); shut() } catch (e) { setError(errText(e)); setBusy(false) }
  }
  const adjust = args => run(() => rpc('pantry.adjust', { id: item.id, ...args }))
  return <div className="nu-pl-sheet">
    <h3>{name}</h3>
    <p className="muted small">{locationLabel(item.location)}{item.purchased ? ' · ' + nt('bought {0}', showDate(item.purchased)) : ''}</p>

    {tracked && <>
      <Field label={nt('How much is left')} group>
        <Stepper value={qty} min={0} step={STEP[item.unit] || 1} unit={item.unit} ariaLabel={nt('amount of {0}', name)} onChange={setQty} />
      </Field>
      <button className="btn" disabled={busy || qty === item.quantity} onClick={() => adjust({ quantity: qty, reason: 'adjust' })}>{nt('Save the amount')}</button>
      <Field label={nt('Used some')} group>
        <div className="nu-pl-inline">
          <NumberField className="field" nullable value={use} aria-label={nt('Amount used ({0})', item.unit)} onChange={setUse} />
          <button className="btn" disabled={busy || !(use > 0)} onClick={() => adjust({ delta: -use, reason: 'consume' })}>{nt('Use {0}', item.unit)}</button>
        </div>
      </Field>
    </>}

    <Field label={nt('How it is doing')} group>
      <div className="chips wrap">
        {['ok', 'low', 'out'].map(s => <button key={s} className={'chip' + (item.state === s ? ' on' : '')} aria-pressed={item.state === s} disabled={busy}
          onClick={() => adjust({ state: s, reason: 'adjust' })}>{STATE_LABEL()[s]}</button>)}
      </div>
    </Field>

    <Field label={nt('Move to')} group>
      <LocationChips value={item.location} label={nt('Move to')} onChange={l => l !== item.location && run(() => rpc('pantry.move', { id: item.id, location: l }))} />
    </Field>

    <div className="nu-pl-actions wrap">
      {!item.opened && <button className="btn" disabled={busy} onClick={() => run(() => rpc('pantry.save', { item: payload(item, { opened: todayISO() }) }), nt('Marked as opened.'))}>{nt('Mark opened')}</button>}
      <button className="btn danger" disabled={busy} onClick={() => run(
        () => (tracked ? rpc('pantry.adjust', { id: item.id, delta: -item.quantity, reason: 'discard' }) : rpc('pantry.adjust', { id: item.id, state: 'out', reason: 'discard' })),
        nt('Discarded.'))}>{nt('Throw away')}</button>
    </div>

    <h4>{nt('Details')}</h4>
    <Field label={nt('Use by')} group>
      <div className="nu-pl-inline">
        <DateField value={expires} onChange={setExpires} label={nt('Use by')} />
        {expires && <button className="btn sm plain" onClick={() => setExpires('')}>{nt('Clear')}</button>}
      </div>
    </Field>
    {tracked && <Field label={nt('Tell me when it drops to ({0})', item.unit)} hint={nt('Leave empty for no alert.')}>
      <NumberField className="field" nullable value={minLevel} onChange={setMinLevel} />
    </Field>}
    <Field label={nt('Notes')}><TextField value={notes} onChange={e => setNotes(e.target.value)} /></Field>
    <button className="btn" disabled={busy} onClick={() => run(() => rpc('pantry.save', { item: payload(item, { expires: expires || null, notes, minLevel: tracked ? minLevel : item.minLevel }) }), nt('Saved.'))}>{nt('Save details')}</button>

    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain danger" disabled={busy} onClick={async () => {
        if (await planConfirm({ title: nt('Remove {0} from the pantry?', name), message: nt('This removes the row. It does not record that you ate or threw it away.'), confirmText: nt('Remove'), danger: true })) run(() => rpc('pantry.delete', { id: item.id }))
      }}>{nt('Remove row')}</button>
      <button className="btn primary" onClick={shut}>{nt('Close')}</button>
    </div>
  </div>
}

export function openBatch(item, onChanged) {
  useUI.getState().openSheet(shut => <Batch item={item} onChanged={onChanged} shut={shut} />)
}
