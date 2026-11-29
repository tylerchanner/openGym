// Adding something to the meal plan: a recipe, a food, a portion of a cooked batch, or a note
// that it is leftovers. Nothing here logs food: a plan entry is only an intention.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { MenuButton, NumberField, SearchField, Segmented, Stepper, TextField } from '../../components/ui.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { Empty, Field, errText, fmt, notify, unitOptions, unitsFor, useRpcData } from '../plan-kit.jsx'
import { WhenFields } from './PlanWhen.jsx'
import { pickFood } from './FoodPicker.jsx'
import Macros from './Macros.jsx'

/** The plan row as plan.save takes it: what the server computed on read is dropped. */
export const entryPayload = e => {
  const { id: _i, name: _n, totals: _t, loggedGroup: _l, position: _p, ...rest } = e
  return rest
}

function RecipeTab({ onEntry }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [servings, setServings] = useState(1)
  const list = useRpcData('recipes.list', { q: q.trim() || undefined })
  const choose = r => { setSel(r); onEntry({ recipeId: r.id, quantity: servings, unit: 'serving' }) }
  return <>
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder={nt('Search recipes')} aria-label={nt('Search recipes')} />
    {list.error && <div className="nu-pl-error" role="alert">{list.error}</div>}
    {list.data && !list.data.length && <Empty>{nt('No recipe found.')}</Empty>}
    <ul className="nu-pl-plain nu-pl-scroll">
      {(list.data || []).map(r => <li key={r.id}>
        <button className={'nu-pl-card nu-pl-tap' + (sel?.id === r.id ? ' on' : '')} aria-pressed={sel?.id === r.id} onClick={() => choose(r)}>
          <span className="nu-pl-row-main"><span className="nu-pl-title">{r.name}</span>
            <span className="small">{r.nutrition?.perServing ? <Macros totals={r.nutrition.perServing} /> : null} <span className="muted">{nt('per serving')}</span></span></span>
        </button>
      </li>)}
    </ul>
    {sel && <Field label={nt('Servings')} group>
      <Stepper value={servings} min={0.5} step={0.5} ariaLabel={nt('servings')} onChange={v => { setServings(v); onEntry({ recipeId: sel.id, quantity: v, unit: 'serving' }) }} />
    </Field>}
  </>
}

function FoodTab({ onEntry }) {
  const [food, setFood] = useState(null)
  const [qty, setQty] = useState(100)
  const [unit, setUnit] = useState('g')
  const emit = (f, q, u) => onEntry(f && q > 0 ? { foodId: f.id, quantity: q, unit: u } : null)
  const pick = async () => {
    const f = await pickFood({ title: nt('Plan a food') })
    if (!f) return
    const u = unitsFor(f).includes('serving') ? 'serving' : f.basis === 'ml' ? 'ml' : 'g'
    setFood(f); setUnit(u); const q = u === 'serving' ? 1 : 100; setQty(q); emit(f, q, u)
  }
  return <>
    <button className="btn" onClick={pick}>{food ? nt('Change food: {0}', food.name) : nt('Choose a food')}</button>
    {food && <div className="nu-pl-inline">
      <NumberField className="field" value={qty} aria-label={nt('Quantity')} onChange={v => { setQty(v); emit(food, v, unit) }} />
      <MenuButton title={nt('Unit')} value={unit} options={unitOptions(unitsFor(food))} onChange={u => { setUnit(u); emit(food, qty, u) }} />
    </div>}
  </>
}

function BatchTab({ onEntry }) {
  const list = useRpcData('pantry.list', {})
  const [sel, setSel] = useState(null)
  const [portions, setPortions] = useState(1)
  const batches = (list.data?.prepared || []).filter(b => b.portionsLeft > 0)
  return <>
    {list.error && <div className="nu-pl-error" role="alert">{list.error}</div>}
    {list.data && !batches.length && <Empty>{nt('No cooked batches with portions left. Prepare a recipe to make one.')}</Empty>}
    <ul className="nu-pl-plain">
      {batches.map(b => <li key={b.id}>
        <button className={'nu-pl-card nu-pl-tap' + (sel?.id === b.id ? ' on' : '')} aria-pressed={sel?.id === b.id} onClick={() => { setSel(b); onEntry({ preparedId: b.id, quantity: portions, unit: 'serving' }) }}>
          <span className="nu-pl-row-main"><span className="nu-pl-title">{b.name}</span>
            <span className="small muted">{nt('{0} portions left', fmt(b.portionsLeft, 2))}</span></span>
        </button>
      </li>)}
    </ul>
    {sel && <Field label={nt('Portions')} group>
      <Stepper value={portions} min={0.5} max={sel.portionsLeft} step={0.5} ariaLabel={nt('portions')} onChange={v => { setPortions(v); onEntry({ preparedId: sel.id, quantity: v, unit: 'serving' }) }} />
    </Field>}
  </>
}

function LeftoverTab({ onEntry }) {
  const [note, setNote] = useState('')
  return <Field label={nt('What are you eating?')} hint={nt('For example "Leftover chicken pasta". It is kept as a reminder and has no numbers.')}>
    <TextField value={note} placeholder={nt('Leftover chicken pasta')} onChange={e => { setNote(e.target.value); onEntry(e.target.value.trim() ? { leftover: true, note: e.target.value.trim() } : null) }} />
  </Field>
}

const TABS = { recipe: RecipeTab, food: FoodTab, batch: BatchTab, leftover: LeftoverTab }

function AddSheet({ date: d0, meal: m0, meals, onSaved, shut }) {
  const [tab, setTab] = useState('recipe')
  const [date, setDate] = useState(d0)
  const [meal, setMeal] = useState(m0)
  const [entry, setEntry] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const Tab = TABS[tab]
  const save = async () => {
    setBusy(true); setError(null)
    try {
      await rpc('plan.save', { entry: { date, meal, ...entry } })
      notify(nt('Added to your plan. Nothing is logged until you eat it.')); onSaved(); shut()
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('Add to the plan')}</h3>
    <WhenFields date={date} meal={meal} meals={meals} onDate={setDate} onMeal={setMeal} />
    <Segmented value={tab} onChange={t => { setTab(t); setEntry(null) }}
      options={[{ value: 'recipe', label: nt('Recipe') }, { value: 'food', label: nt('Food') }, { value: 'batch', label: nt('Batch') }, { value: 'leftover', label: nt('Leftover') }]} />
    <Tab onEntry={setEntry} />
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={busy || !entry} onClick={save}>{busy ? nt('Saving...') : nt('Add to plan')}</button>
    </div>
  </div>
}

export function openPlanAdd({ date, meal, meals, onSaved }) {
  useUI.getState().openSheet(shut => <AddSheet date={date} meal={meal} meals={meals} onSaved={onSaved} shut={shut} />)
}
