// Quick add: one sheet, no navigation. Search or pick from favourites / recent / frequent /
// recipes / prepared / templates, set how much inline, tick several, log them into one meal.
// A saved food with a serving is Quick add, the food, Log: three taps.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import Icon from '../../components/Icon.jsx'
import { MenuButton, NumberField, SearchField, Segmented, Stepper, TextField } from '../../components/ui.jsx'
import { fmtDate } from '../../lib/format.js'
import { portionTotals } from '../../../../api/nutrition/core/recipe.js'
import { sum, times } from '../../../../api/nutrition/core/nutrients.js'
import { rpc } from '../api.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { defaultChoice, defaultMeal, mealName, msg, previewTotals, todayISO, toItem } from '../util.js'
import Macros, { kcalText } from './Macros.jsx'
import QtyRow from './QtyRow.jsx'
import { logItems } from './logging.jsx'

/** Open the quick-add sheet for a date (and a meal, and maybe a food already chosen). */
export function openQuickAdd({ date, meal, foodId, mode } = {}) {
  return useUI.getState().openSheet(close => <QuickAdd date={date || todayISO()} meal={meal} foodId={foodId} mode={mode} close={close} />)
}

const LISTS = [['favourites', 'Favourites'], ['recent', 'Recent'], ['frequent', 'Frequent'], ['recipes', 'Recipes'], ['prepared', 'Prepared'], ['templates', 'Templates']]
const KIND = { favourites: 'food', recent: 'food', frequent: 'food', recipes: 'recipe', prepared: 'prepared', templates: 'template' }
const cand = (kind, obj) => ({ key: kind[0] + ':' + obj.id, kind, obj })

function startState(c) {
  if (c.kind === 'food') return { c, choice: defaultChoice(c.obj) }
  if (c.kind === 'recipe') return { c, mode: 'servings', qty: 1 }
  if (c.kind === 'prepared') return { c, mode: 'portions', qty: 1 }
  return { c }
}

/** The LogItem(s) a selection stands for. */
export function itemsOf(s) {
  const o = s.c.obj
  switch (s.c.kind) {
    case 'food': return [toItem(o, s.choice)]
    case 'recipe': return [s.mode === 'grams' ? { recipeId: o.id, grams: s.qty } : { recipeId: o.id, servings: s.qty }]
    case 'prepared': return [s.mode === 'grams' ? { preparedId: o.id, grams: s.qty } : { preparedId: o.id, portions: s.qty }]
    default: return (o.items || []).map(i => ({ ...i }))
  }
}

/** Totals a selection stands for, from the shared core, or null when they cannot be worked out. */
export function totalsOf(s) {
  const o = s.c.obj
  try {
    if (s.c.kind === 'food') return previewTotals(o, s.choice)?.totals ?? null
    if (!(s.qty > 0)) return null
    if (s.c.kind === 'recipe') return o.nutrition ? portionTotals(o.nutrition, o, s.mode === 'grams' ? { grams: s.qty } : { servings: s.qty }).totals : null
    if (s.c.kind === 'prepared') {
      if (s.mode === 'portions') return o.perPortion ? times(o.perPortion, s.qty) : null
      return o.perPortion && o.portionWeight ? times(o.perPortion, s.qty / o.portionWeight) : null
    }
  } catch { /* a recipe with no cooked weight, logged by weight */ }
  return null
}

function QuickAdd({ date, meal: mealIn, foodId, mode: modeIn, close }) {
  const settings = useRpc('settings.get')
  const quick = useRpc('foods.quick')
  const [mode, setMode] = useState(modeIn || 'foods')
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null)
  const [searchErr, setSearchErr] = useState(null)
  const [list, setList] = useState(null)
  const [sel, setSel] = useState({})
  const [mealPick, setMealPick] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const meals = settings.data?.meals
  const meal = mealPick || mealIn || defaultMeal(meals)
  const seq = useRef(0)

  useEffect(() => {
    if (!q.trim()) { setFound(null); setSearchErr(null); return }
    const n = ++seq.current
    const tm = setTimeout(() => {
      rpc('foods.search', { q: q.trim(), limit: 30 }).then(r => { if (n === seq.current) { setFound(r || []); setSearchErr(null) } },
        e => { if (n === seq.current) setSearchErr(msg(e)) })
    }, 180)
    return () => clearTimeout(tm)
  }, [q])

  useEffect(() => {
    if (!foodId) return
    rpc('foods.get', { id: foodId }).then(f => setSel(s => ({ ...s, ['f:' + f.id]: startState(cand('food', f)) })), e => setError(msg(e)))
  }, [foodId])

  const qd = quick.data || {}
  const tabs = LISTS.filter(([k]) => (qd[k] || []).length)
  const tab = list && tabs.some(([k]) => k === list) ? list : tabs[0]?.[0]
  const shown = useMemo(() => {
    if (q.trim()) {
      const w = q.trim().toLowerCase()
      const hit = o => (o.name || '').toLowerCase().includes(w)
      return [...(found || []).map(f => cand('food', f)), ...(qd.recipes || []).filter(hit).map(r => cand('recipe', r)),
        ...(qd.prepared || []).filter(hit).map(p => cand('prepared', p)), ...(qd.templates || []).filter(hit).map(t => cand('template', t))]
    }
    return tab ? (qd[tab] || []).map(o => cand(KIND[tab], o)) : []
  }, [q, found, quick.data, tab])

  const picked = Object.values(sel)
  const items = picked.flatMap(itemsOf)
  const total = picked.length ? sum(picked.map(totalsOf).filter(Boolean)) : null
  const valid = picked.length > 0 && picked.every(s => s.c.kind === 'template' || (s.c.kind === 'food' ? s.choice.qty > 0 : s.qty > 0))

  const toggle = c => setSel(s => { const n = { ...s }; if (n[c.key]) delete n[c.key]; else n[c.key] = startState(c); return n })
  const patch = (key, p) => setSel(s => ({ ...s, [key]: { ...s[key], ...p } }))

  const log = async list => {
    setBusy(true); setError(null)
    try {
      await logItems({ date, meal, items: list, source: mode === 'calories' ? 'quick' : 'manual', where: mealName(meals, meal) })
      close()
    } catch (e) { setError(msg(e)); setBusy(false) }
  }

  return <div className="sheet-body nu-qa">
    <div className="sheet-title">{nt('Quick add')}</div>
    <div className="nu-qa-top">
      <MenuButton title={nt('Meal')} value={meal} options={(meals?.filter(m => m.on || m.id === meal) || [{ id: meal, name: mealName(meals, meal) }]).map(m => ({ value: m.id, label: m.name }))} onChange={setMealPick} />
      {date !== todayISO() && <span className="muted small">{nt('for {0}', fmtDate(date, true))}</span>}
    </div>
    <Segmented value={mode} onChange={setMode} options={[{ value: 'foods', label: nt('Foods') }, { value: 'calories', label: nt('Quick calories') }]} />
    {error && <div className="nu-error" role="alert">{error}</div>}

    {mode === 'foods' ? <>
      <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder={nt('Search your foods')} aria-label={nt('Search your foods')} />
      {searchErr && <div className="nu-error" role="alert">{searchErr}</div>}
      {!q.trim() && quick.error && <div className="nu-error" role="alert">{quick.error.message}</div>}
      {!q.trim() && tabs.length > 0 && <div className="chips nu-qa-tabs" role="group" aria-label={nt('Lists')}>
        {tabs.map(([k, label]) => <button key={k} className={'chip' + (tab === k ? ' on' : '')} aria-pressed={tab === k} onClick={() => setList(k)}>{nt(label)}</button>)}
      </div>}
      <ul className="nu-list nu-qa-list" aria-busy={quick.loading || (q.trim() && !found)}>
        {shown.map(c => <Cand key={c.key} c={c} s={sel[c.key]} onToggle={() => toggle(c)} onPatch={p => patch(c.key, p)} />)}
      </ul>
      {!shown.length && !(q.trim() ? !found : quick.loading) && <div className="muted small nu-empty">
        {q.trim() ? nt('No saved food matches "{0}".', q.trim()) : nt('Nothing saved yet. Add a food under Foods, scan a barcode, or use Quick calories.')}
      </div>}
      <div className="nu-foot">
        <button className="btn primary" disabled={!valid || busy} onClick={() => log(items)}>
          {picked.length > 1 ? nt('Log {0} items · {1}', picked.length, kcalText(total)) : picked.length === 1 && total ? nt('Log · {0}', kcalText(total)) : nt('Log')}
        </button>
      </div>
    </> : <QuickCalories busy={busy} onLog={item => log([item])} />}
  </div>
}

function Cand({ c, s, onToggle, onPatch }) {
  const o = c.obj
  const on = !!s
  const sub = c.kind === 'food' ? (() => { const p = previewTotals(o, defaultChoice(o)); return p ? <Macros totals={p.totals} /> : null })()
    : c.kind === 'recipe' ? (o.nutrition?.perServing ? <Macros totals={o.nutrition.perServing} /> : null)
    : c.kind === 'prepared' ? (o.perPortion ? <Macros totals={o.perPortion} /> : null)
    : <span>{nt('{0} items', (o.items || []).length)}</span>
  const hint = c.kind === 'food' ? [o.brand, defaultChoice(o).key === 'base' ? nt('per 100 {0}', o.basis === 'ml' ? 'ml' : 'g') : nt('per serving')].filter(Boolean).join(' · ')
    : c.kind === 'recipe' ? nt('recipe, per serving') : c.kind === 'prepared' ? nt('{0} portions left, per portion', o.portionsLeft ?? '?') : nt('template')
  return <li className={'nu-cand' + (on ? ' on' : '')}>
    <button className="nu-row" aria-pressed={on} onClick={onToggle}>
      <span className="nu-row-main">
        <span className="nu-row-title">{o.name}</span>
        <span className="muted small"> {hint}</span>
        {sub && <span className="small nu-row-sub">{sub}</span>}
      </span>
      <span className={'nu-tick' + (on ? ' on' : '')} aria-hidden="true">{on && <Icon name="check" />}</span>
    </button>
    {on && (c.kind === 'food' ? <div className="nu-cand-body"><QtyRow food={o} value={s.choice} onChange={choice => onPatch({ choice })} /></div>
      : c.kind === 'template' ? null
      : <div className="nu-cand-body"><PortionRow c={c} s={s} onPatch={onPatch} /></div>)}
  </li>
}

function PortionRow({ c, s, onPatch }) {
  const o = c.obj
  const isRecipe = c.kind === 'recipe'
  const canWeigh = isRecipe ? !!o.nutrition?.cookedWeight : !!o.portionWeight
  const unitLabel = isRecipe ? nt('servings') : nt('portions')
  const t = totalsOf(s)
  return <div className="nu-qty">
    <div className="nu-qty-ctl">
      <Stepper value={s.qty} min={0} ariaLabel={nt('amount of {0}', o.name)}
        onStep={(v, _s, dir) => s.mode === 'grams' ? Math.max(0, dir > 0 ? v + 10 : v - 10) : dir > 0 ? (v < 1 ? v + 0.25 : v + 0.5) : (v <= 1 ? Math.max(0.25, v - 0.25) : v - 0.5)}
        onChange={qty => onPatch({ qty })} />
      {canWeigh
        ? <MenuButton title={nt('Unit')} value={s.mode} options={[{ value: isRecipe ? 'servings' : 'portions', label: unitLabel }, { value: 'grams', label: 'g' }]}
          onChange={m => onPatch({ mode: m, qty: m === 'grams' ? 100 : 1 })} />
        : <span className="nu-unit">{unitLabel}</span>}
    </div>
    <div className="nu-qty-tot small" aria-live="polite">{t ? <Macros totals={t} /> : <span className="muted">{nt('Totals are not available for this amount.')}</span>}</div>
  </div>
}

function QuickCalories({ busy, onLog }) {
  const [f, setF] = useState({ name: '', kcal: null, protein: null, carbs: null, fat: null })
  const set = k => v => setF(s => ({ ...s, [k]: v }))
  const ok = f.kcal != null && f.kcal >= 0
  const submit = e => {
    e.preventDefault()
    if (!ok) return
    const quick = { name: f.name.trim() || nt('Quick calories'), kcal: f.kcal }
    for (const k of ['protein', 'carbs', 'fat']) if (f[k] != null) quick[k] = f[k]
    onLog({ quick })
  }
  return <form className="nu-qc" onSubmit={submit}>
    <label className="nu-label">{nt('What was it? (optional)')}<TextField value={f.name} onChange={e => set('name')(e.target.value)} maxLength={80} /></label>
    <div className="nu-grid4">
      <label className="nu-label">{nt('Calories (kcal)')}<NumberField className="field" nullable value={f.kcal} onChange={set('kcal')} /></label>
      <label className="nu-label">{nt('Protein (g)')}<NumberField className="field" nullable value={f.protein} onChange={set('protein')} /></label>
      <label className="nu-label">{nt('Carbs (g)')}<NumberField className="field" nullable value={f.carbs} onChange={set('carbs')} /></label>
      <label className="nu-label">{nt('Fat (g)')}<NumberField className="field" nullable value={f.fat} onChange={set('fat')} /></label>
    </div>
    <p className="muted small">{nt('Only calories are needed. Anything you leave empty stays unknown, it is not counted as zero.')}</p>
    <div className="nu-foot"><button type="submit" className="btn primary" disabled={!ok || busy}>{nt('Log')}</button></div>
  </form>
}
