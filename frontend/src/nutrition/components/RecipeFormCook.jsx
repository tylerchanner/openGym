// Eating and cooking a saved recipe: log a portion of it to the diary, or prepare a batch
// (which takes the raw ingredients out of the pantry and makes portions you can log later).
import { useMemo, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import DateField from '../../components/DateField.jsx'
import { NumberField, Segmented } from '../../components/ui.jsx'
import { portionTotals } from '../../../../api/nutrition/core/recipe.js'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { Field, LOCATIONS, addDays, defaultMeal, errText, locationLabel, notify, todayISO, useSettings } from '../plan-kit.jsx'
import { stockText } from '../util.js'
import { groupProposals, offerStock } from './logging.jsx'
import { nutritionOf } from './RecipeFormNutrition.jsx'
import { WhenFields } from './PlanWhen.jsx'
import Macros from './Macros.jsx'

function LogPortion({ recipe, foodsById, shut }) {
  const { meals } = useSettings()
  const n = useMemo(() => nutritionOf(recipe, foodsById), [recipe, foodsById])
  const [mode, setMode] = useState('servings')
  const [amount, setAmount] = useState(1)
  const [date, setDate] = useState(todayISO())
  const [meal, setMeal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const hasWeight = !!n.cookedWeight
  const preview = useMemo(() => {
    try { return portionTotals(n, recipe, mode === 'grams' ? { grams: amount } : { servings: amount }).totals } catch { return null }
  }, [n, recipe, mode, amount])
  const chosen = meal || defaultMeal(meals)
  const log = async () => {
    setBusy(true); setError(null)
    try {
      const item = mode === 'grams' ? { recipeId: recipe.id, grams: amount } : { recipeId: recipe.id, servings: amount }
      const r = await rpc('diary.add', { date, meal: chosen, items: [item], source: 'manual' })
      notify(nt('Logged to {0}.', meals.find(m => m.id === chosen)?.name || chosen))
      offerStock(r)
      shut()
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('Log {0}', recipe.name)}</h3>
    <Segmented value={mode} onChange={v => { setMode(v); setAmount(v === 'grams' ? Math.round((n.servingWeight || 300)) : 1) }}
      options={[{ value: 'servings', label: nt('Servings') }, { value: 'grams', label: nt('Grams of the batch') }]} />
    {mode === 'grams' && !hasWeight && <p className="muted small" role="note">{nt('Weigh the finished batch and save it on the recipe first to log by weight.')}</p>}
    <Field label={mode === 'grams' ? nt('Grams eaten') : nt('Servings eaten')}>
      <NumberField className="field" value={amount} onChange={setAmount} />
    </Field>
    {mode === 'servings' && <div className="chips wrap" role="group" aria-label={nt('Common amounts')}>
      {[0.5, 1, 1.5, 2].map(v => <button key={v} className={'chip' + (amount === v ? ' on' : '')} onClick={() => setAmount(v)}>{v}</button>)}
    </div>}
    <div className="nu-pl-preview" aria-live="polite">{preview ? <Macros totals={preview} /> : <span className="muted">{nt('No numbers for this amount yet.')}</span>}</div>
    <WhenFields date={date} meal={chosen} meals={meals} onDate={setDate} onMeal={setMeal} />
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={busy || !(amount > 0) || (mode === 'grams' && !hasWeight)} onClick={log}>{busy ? nt('Logging...') : nt('Log it')}</button>
    </div>
  </div>
}

export function openLogPortion(recipe, foodsById) {
  useUI.getState().openSheet(shut => <LogPortion recipe={recipe} foodsById={foodsById} shut={shut} />)
}

function Prepare({ recipe, shut }) {
  const { settings } = useSettings()
  const [servings, setServings] = useState(recipe.servings)
  const [weight, setWeight] = useState(recipe.cookedWeight)
  const [location, setLocation] = useState('fridge')
  const [expires, setExpires] = useState(addDays(todayISO(), 3))
  const [pick, setPick] = useState(null)
  const [taken, setTaken] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const mode = pick ?? settings?.stock?.mode ?? 'off'
  const go = async () => {
    setBusy(true); setError(null)
    try {
      setDone(await rpc('recipes.prepare', {
        id: recipe.id, servings, cookedWeight: weight || undefined, location, expires: expires || undefined, stock: mode,
      }))
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const take = async proposed => {
    setBusy(true); setError(null)
    try { for (const g of groupProposals(proposed)) await rpc('stock.apply', g); setTaken(true) } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  if (done) {
    const s = done.stock || {}
    return <div className="nu-pl-sheet">
      <h3>{nt('Batch ready')}</h3>
      <p>{nt('{0} is in your pantry as {1} portions.', done.prepared?.name || recipe.name, done.prepared?.portionsTotal ?? servings)}</p>
      {done.prepared?.perPortion && <div className="nu-pl-preview"><Macros totals={done.prepared.perPortion} /> <span className="muted small">{nt('per portion')}</span></div>}
      {!!s.applied?.length && <><h4>{nt('Taken out of the pantry')}</h4><ul className="nu-pl-plain">{s.applied.map((d, i) => <li key={i}>{stockText(d)}</li>)}</ul></>}
      {!!s.proposed?.length && (taken
        ? <><h4>{nt('Taken out of the pantry')}</h4><ul className="nu-pl-plain">{s.proposed.map((d, i) => <li key={i}>{stockText(d)}</li>)}</ul></>
        : <><h4>{nt('Take these out of the pantry?')}</h4><ul className="nu-pl-plain">{s.proposed.map((d, i) => <li key={i}>{stockText(d)}</li>)}</ul>
          <button className="btn" disabled={busy} onClick={() => take(s.proposed)}>{busy ? nt('Updating...') : nt('Take them out')}</button>
          <p className="muted small">{nt('Done leaves the pantry as it is.')}</p></>)}
      {error && <div className="nu-pl-error" role="alert">{error}</div>}
      {!s.applied?.length && !s.proposed?.length && <p className="muted small">{mode !== 'off' ? nt('Nothing was taken out of the pantry: no tracked stock matched.') : nt('The pantry was left as it was.')}</p>}
      {!!s.shortfall?.length && <div className="nu-pl-problems" role="alert"><b>{nt('Not enough in the pantry')}</b>
        <ul>{s.shortfall.map((d, i) => <li key={i}>{stockText(d)}</li>)}</ul>
        <p className="small">{nt('The batch was still made. Update the pantry if your stock was out of date.')}</p></div>}
      <div className="nu-pl-actions"><button className="btn primary" onClick={shut}>{nt('Done')}</button></div>
    </div>
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('Prepare a batch of {0}', recipe.name)}</h3>
    <p className="muted small">{nt('Makes portions you can log one by one. The raw ingredients come out of the pantry once, now.')}</p>
    <Field label={nt('Servings in the batch')}><NumberField className="field" value={servings} onChange={setServings} /></Field>
    <Field label={nt('Weight of the finished batch (g)')}><NumberField className="field" nullable value={weight} onChange={setWeight} /></Field>
    <Field label={nt('Keep it in')} group>
      <div className="chips wrap">{LOCATIONS.filter(l => l !== 'supplements').map(l => <button key={l} className={'chip' + (location === l ? ' on' : '')} aria-pressed={location === l}
        onClick={() => { setLocation(l); setExpires(addDays(todayISO(), l === 'freezer' ? 90 : l === 'fridge' ? 3 : 7)) }}>{locationLabel(l)}</button>)}</div>
    </Field>
    <Field label={nt('Eat by')} group><DateField value={expires} onChange={setExpires} label={nt('Eat by')} /></Field>
    <Field label={nt('Ingredients in the pantry')} group>
      <Segmented value={mode} onChange={setPick}
        options={[{ value: 'auto', label: nt('Take them out') }, { value: 'ask', label: nt('Ask me first') }, { value: 'off', label: nt('Leave them') }]} />
    </Field>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={busy || !(servings > 0)} onClick={go}>{busy ? nt('Preparing...') : nt('Prepare batch')}</button>
    </div>
  </div>
}

export function openPrepareBatch(recipe) {
  useUI.getState().openSheet(shut => <Prepare recipe={recipe} shut={shut} />)
}

