// Scan or type a barcode. A food you already saved is logged or opened; an Open Food Facts
// product comes back as a draft to check before it is saved; anything else gets a plain message
// and the other ways in (typing it by hand, photographing the label).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import CameraScan from '../../components/CameraScan.jsx'
import { MenuButton, TextField } from '../../components/ui.jsx'
import { MOBILE } from '../../lib/mobile.js'
import { MODULE_MISSING, scanCode, webScanner } from '../../lib/scan.js'
import { rpc } from '../api.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { defaultChoice, defaultMeal, goTo, mealName, msg, tableServing, toItem, todayISO } from '../util.js'
import Flags from './Flags.jsx'
import NutritionTable from './NutritionTable.jsx'
import QtyRow from './QtyRow.jsx'
import { logItems } from './logging.jsx'
import { openLabelCapture } from './LabelCapture.jsx'

export function openBarcode({ date, meal } = {}) {
  return useUI.getState().openSheet(close => <Barcode date={date || todayISO()} meal={meal} close={close} />)
}

/** Digits only, 6 to 14 of them (EAN-8, UPC-A, EAN-13, ITF-14): what a food's barcode is. */
export const cleanCode = s => { const c = String(s ?? '').replace(/[\s-]/g, ''); return /^\d{6,14}$/.test(c) ? c : null }

function Barcode({ date, meal: mealIn, close }) {
  const settings = useRpc('settings.get')
  const [cam, setCam] = useState(true)
  const [typed, setTyped] = useState('')
  const [code, setCode] = useState(null)
  const [state, setState] = useState(null)   // { loading } | { local, external, error } | { failed }
  const [mealPick, setMealPick] = useState(null)
  const meals = settings.data?.meals
  const meal = mealPick || mealIn || defaultMeal(meals)

  const lookup = useCallback(async raw => {
    const c = cleanCode(raw)
    if (!c) { setState({ failed: nt('That does not look like a product barcode. They are 8 to 13 digits.') }); return }
    setCam(false); setCode(c); setState({ loading: true })
    try { setState(await rpc('foods.barcode', { code: c })) } catch (e) { setState({ failed: msg(e) }) }
  }, [])

  const found = useCallback(c => lookup(c?.value ?? c), [lookup])
  const nativeTried = useRef(false)
  useEffect(() => {   // the apps use the phone's own scanner where there is one
    if (!MOBILE || nativeTried.current) return
    nativeTried.current = true
    ;(async () => {
      try {
        if (await webScanner()) return
        setCam(false)
        const c = await scanCode()
        if (c?.value) lookup(c.value)
      } catch (e) { setCam(e?.message === MODULE_MISSING || e?.message === 'unsupported') }
    })()
  }, [lookup])

  const mealOpts = (meals || []).filter(m => m.on || m.id === meal).map(m => ({ value: m.id, label: m.name }))
  const ctx = { date, meal, mealLabel: mealName(meals, meal), close }

  return <div className="sheet-body nu-barcode">
    <div className="sheet-title">{nt('Scan a barcode')}</div>
    {cam && <CameraScan importPhoto onFound={found} onCancel={() => setCam(false)} onImportError={m => setState({ failed: m })} />}
    <form className="nu-inline" onSubmit={e => { e.preventDefault(); lookup(typed) }}>
      <label className="nu-label nu-grow">{nt('Or type the number under the bars')}
        <TextField inputMode="numeric" value={typed} onChange={e => setTyped(e.target.value)} placeholder="5000000000000" />
      </label>
      <button type="submit" className="btn tinted sm" disabled={!typed.trim() || state?.loading}>{nt('Look up')}</button>
    </form>
    {!cam && !code && <button className="btn plain" onClick={() => setCam(true)}>{nt('Use the camera')}</button>}

    <div aria-live="polite" aria-busy={!!state?.loading}>
      {state?.loading && <p className="muted">{nt('Looking up {0}...', code)}</p>}
      {state?.failed && <Nothing code={code} message={state.failed} ctx={ctx} retry={code && cleanCode(code) ? () => lookup(code) : null} />}
      {state && !state.loading && !state.failed && (state.local
        ? <LocalFood food={state.local} ctx={ctx} mealOpts={mealOpts} onMeal={setMealPick} />
        : state.external ? <External draft={state.external} code={code} ctx={ctx} />
        : <Nothing code={code} message={state.error || nt('No product with that barcode in your foods or in Open Food Facts.')} ctx={ctx} />)}
    </div>
    <button className="btn plain" onClick={close}>{nt('Close')}</button>
  </div>
}

function LocalFood({ food, ctx, mealOpts, onMeal }) {
  const [choice, setChoice] = useState(() => defaultChoice(food))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const log = async () => {
    setBusy(true); setError(null)
    try { await logItems({ date: ctx.date, meal: ctx.meal, items: [toItem(food, choice)], source: 'manual', where: ctx.mealLabel }); ctx.close() }
    catch (e) { setError(msg(e)); setBusy(false) }
  }
  return <div className="card nu-found">
    <div className="nu-row-title">{food.name}{food.brand && <span className="muted small"> {food.brand}</span>}</div>
    <div className="small muted">{nt('This is in your foods.')}</div>
    <QtyRow food={food} value={choice} onChange={setChoice} />
    {mealOpts.length > 0 && <div className="nu-edit-row"><MenuButton title={nt('Meal')} value={ctx.meal} options={mealOpts} onChange={onMeal} /></div>}
    {error && <div className="nu-error" role="alert">{error}</div>}
    <button className="btn primary" onClick={log} disabled={busy || !(choice.qty > 0)}>{nt('Log to {0}', ctx.mealLabel)}</button>
    <button className="btn tinted" onClick={() => goTo(ctx.close, '/food/foods/' + food.id)}>{nt('Open this food')}</button>
  </div>
}

function External({ draft, code, ctx }) {
  const d = { ...draft, barcode: draft.barcode || code }
  return <div className="card nu-found">
    <div className="nu-row-title">{d.name || nt('Unnamed product')}{d.brand && <span className="muted small"> {d.brand}</span>}</div>
    <p className="small muted">{nt('Found in Open Food Facts. These values come from other people, so check them against the pack before you rely on them.')}</p>
    <NutritionTable per100={d.per100} basis={d.basis} serving={tableServing(d)} packageSize={d.packageSize} estimated={d.estimated} />
    <Flags draft={d} />
    <button className="btn primary" onClick={() => goTo(ctx.close, '/food/foods/new', { draft: d, date: ctx.date, meal: ctx.meal })}>{nt('Check and save')}</button>
  </div>
}

function Nothing({ code, message, ctx, retry }) {
  return <div className="card nu-found">
    <p role="alert">{message}</p>
    {retry && <button className="btn tinted" onClick={retry}>{nt('Try again')}</button>}
    <button className="btn tinted" onClick={() => goTo(ctx.close, '/food/foods/new', { draft: { ...(code ? { barcode: code } : {}) }, date: ctx.date, meal: ctx.meal })}>{nt('Enter it by hand')}</button>
    <button className="btn tinted" onClick={() => { ctx.close(); openLabelCapture({ date: ctx.date, meal: ctx.meal, barcode: code }) }}>{nt('Photograph the label')}</button>
  </div>
}
