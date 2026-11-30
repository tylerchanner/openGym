// Cooked batches in the fridge or freezer: portions left of the total, what a portion gives, and
// the three things you do with one: log a portion, correct the count, throw the rest away.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { Stepper } from '../../components/ui.jsx'
import { times } from '../../../../api/nutrition/core/nutrients.js'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { Block, Field, errText, expiryInfo, fmt, locationLabel, notify, showDate, todayISO, defaultMeal, useSettings } from '../plan-kit.jsx'
import { WhenFields } from './PlanWhen.jsx'
import { planConfirm } from './PlanSheets.jsx'
import { offerStock } from './logging.jsx'
import Macros from './Macros.jsx'

function LogPrepared({ batch, onChanged, shut }) {
  const { meals } = useSettings()
  const [portions, setPortions] = useState(1)
  const [date, setDate] = useState(todayISO())
  const [meal, setMeal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const chosen = meal || defaultMeal(meals)
  const go = async () => {
    setBusy(true); setError(null)
    try {
      const r = await rpc('diary.add', { date, meal: chosen, items: [{ preparedId: batch.id, portions }], source: 'manual' })
      notify(nt('Logged {0}.', batch.name)); offerStock(r); onChanged(); shut()
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('Log {0}', batch.name)}</h3>
    <p className="muted small">{nt('{0} of {1} portions left.', fmt(batch.portionsLeft, 2), batch.portionsTotal)}</p>
    <Field label={nt('Portions eaten')} group><Stepper value={portions} min={0.25} step={0.5} ariaLabel={nt('portions')} onChange={setPortions} /></Field>
    <div className="nu-pl-preview"><Macros totals={times(batch.perPortion, portions)} /></div>
    <WhenFields date={date} meal={chosen} meals={meals} onDate={setDate} onMeal={setMeal} />
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={busy || !(portions > 0)} onClick={go}>{busy ? nt('Logging...') : nt('Log it')}</button>
    </div>
  </div>
}

function AdjustPrepared({ batch, onChanged, shut }) {
  const [left, setLeft] = useState(batch.portionsLeft)
  const [error, setError] = useState(null)
  const run = async (fn, msg) => {
    try { await fn(); notify(msg); onChanged(); shut() } catch (e) { setError(errText(e)) }
  }
  return <div className="nu-pl-sheet">
    <h3>{batch.name}</h3>
    <Field label={nt('Portions left')} group><Stepper value={left} min={0} max={batch.portionsTotal} step={1} ariaLabel={nt('portions left')} onChange={setLeft} /></Field>
    <div className="nu-pl-actions wrap">
      <button className="btn" disabled={left === batch.portionsLeft} onClick={() => run(() => rpc('prepared.adjust', { id: batch.id, delta: left - batch.portionsLeft, reason: 'adjust' }), nt('Portions updated.'))}>{nt('Save')}</button>
      <button className="btn danger" onClick={() => run(() => rpc('prepared.adjust', { id: batch.id, delta: -batch.portionsLeft, reason: 'discard' }), nt('Discarded.'))}>{nt('Throw the rest away')}</button>
    </div>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain danger" onClick={async () => {
        if (await planConfirm({ title: nt('Remove {0}?', batch.name), message: nt('The batch is removed from the pantry. Meals you already logged from it stay in your diary.'), confirmText: nt('Remove'), danger: true })) run(() => rpc('prepared.delete', { id: batch.id }), nt('Removed.'))
      }}>{nt('Remove batch')}</button>
      <button className="btn primary" onClick={shut}>{nt('Close')}</button>
    </div>
  </div>
}

const open = (C, batch, onChanged) => useUI.getState().openSheet(shut => <C batch={batch} onChanged={onChanged} shut={shut} />)

export default function PantryPrepared({ batches, today, onChanged }) {
  if (!batches?.length) return null
  return <Block title={nt('Cooked batches')} count={batches.length}>
    <ul className="nu-pl-plain">
      {batches.map(b => {
        const exp = expiryInfo(b.expires, today)
        return <li key={b.id} className="nu-pl-card">
          <div className="nu-pl-row-main">
            <span className="nu-pl-title">{b.name}</span>
            <span className="small"><b>{nt('{0} of {1} portions left', fmt(b.portionsLeft, 2), b.portionsTotal)}</b> · {locationLabel(b.location)}</span>
            <span className="small"><Macros totals={b.perPortion} /> <span className="muted">{nt('per portion')}</span></span>
            <span className="nu-pl-meta small">
              {b.madeOn && <span className="muted">{nt('Made {0}', showDate(b.madeOn))}</span>}
              {exp && <span className={'nu-pl-flag ' + exp.tone}>{exp.text}</span>}
            </span>
          </div>
          <div className="nu-pl-actions wrap">
            <button className="btn sm primary" disabled={!(b.portionsLeft > 0)} onClick={() => open(LogPrepared, b, onChanged)}>{nt('Log a portion')}</button>
            <button className="btn sm" onClick={() => open(AdjustPrepared, b, onChanged)}>{nt('Adjust')}</button>
          </div>
        </li>
      })}
    </ul>
  </Block>
}

