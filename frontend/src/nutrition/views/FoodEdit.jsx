// One food: every field the database keeps. Values nobody knows stay empty (unknown), never 0, and
// the screen says which are missing or worked out before it is saved. A draft from a barcode,
// a label or the AI arrives unverified; "Verified" is the person saying they checked it.
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { MenuButton, NumberField, Switch, TextArea, TextField, Segmented } from '../../components/ui.jsx'
import { useUI } from '../../store/useUI.js'
import { NUTRIENTS, LABELS, scale } from '../../../../api/nutrition/core/nutrients.js'
import { normalizeLabel } from '../../../../api/nutrition/core/label.js'
import { rpc } from '../api.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { KINDS, SOURCES, foodFromDraft, foodPayload, msg, tableServing } from '../util.js'
import { DetailHeader } from '../components/Header.jsx'
import Macros from '../components/Macros.jsx'
import NutritionTable from '../components/NutritionTable.jsx'
import ChipInput from '../components/ChipInput.jsx'
import PhotoSlot from '../components/PhotoSlot.jsx'
import { openQuickAdd } from '../components/QuickAdd.jsx'

const UNIT = { kcal: 'kcal' }
const MICRO_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/
const hasValues = d => !!d?.per100 && Object.values(d.per100).some(v => v != null)

/** The warnings the shared label check gives for the values as they stand now. */
export function liveWarnings(f) {
  const p = f.per100 || {}
  if (!NUTRIENTS.some(k => p[k] != null)) return []
  try {
    return normalizeLabel({ basis: 'per100', unit: f.basis, values: { energyKcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, satFat: p.satFat, fibre: p.fibre, sugars: p.sugars, salt: p.salt } }).warnings
  } catch (e) { return [e.message] }
}

function startFood(draft) {
  if (!draft || !hasValues(draft)) return { ...foodFromDraft(draft || {}), source: draft?.source || 'manual', verified: draft?.verified ?? true }
  return { ...foodFromDraft(draft), source: draft.source || (draft.barcode ? 'barcode' : 'label'), verified: false }
}

export default function FoodEdit() {
  const { id } = useParams()
  const loc = useLocation()
  const nav = useNavigate()
  const isNew = id === 'new'
  const draft = isNew ? loc.state?.draft : null
  const settings = useRpc('settings.get')
  const existing = useRpc('foods.get', { id }, { skip: isNew })
  const [f, setF] = useState(() => (isNew ? startFood(draft) : null))
  const [micros, setMicros] = useState([])
  const [estimated, setEstimated] = useState(() => new Set(draft?.estimated || []))
  const [edited, setEdited] = useState(false)
  const [stale, setStale] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(null)

  useEffect(() => {
    if (isNew) { setMicros(Object.entries(draft?.per100?.micros || {}).map(([k, v]) => ({ k, v }))); return }
    if (existing.data) { setF(foodFromDraft(existing.data)); setMicros(Object.entries(existing.data.per100?.micros || {}).map(([k, v]) => ({ k, v }))) }
  }, [existing.data])   // eslint-disable-line

  const set = (k, v) => setF(s => ({ ...s, [k]: v }))
  const setNut = (k, v) => { setEdited(true); setEstimated(s => { const n = new Set(s); n.delete(k); return n }); setF(s => ({ ...s, per100: { ...s.per100, [k]: v } })) }
  const setServing = (i, p) => setF(s => ({ ...s, servings: s.servings.map((x, j) => j === i ? { ...x, ...p } : x) }))
  const photo = (k, id) => { if (f[k] && f[k] !== id) setStale(s => [...s, f[k]]); set(k, id) }

  const warnings = useMemo(() => {
    if (!f) return []
    const live = liveWarnings(f)
    return edited ? live : [...new Set([...(draft?.warnings || []), ...live])]
  }, [f, edited])   // eslint-disable-line

  if (!f) return <div className="narrow">
    <DetailHeader title={nt('Food')} to="/food/foods" />
    {existing.error ? <div className="nu-error" role="alert">{existing.error.message}<button className="btn xs tinted" onClick={existing.reload}>{nt('Try again')}</button></div>
      : <div className="nu-loading" aria-busy="true" />}
  </div>

  const missing = NUTRIENTS.filter(k => f.per100[k] == null)
  const unit = f.basis === 'ml' ? 'ml' : 'g'
  const currency = settings.data?.currency || ''
  const microsObj = Object.fromEntries(micros.filter(m => MICRO_KEY.test(m.k) && m.v != null).map(m => [m.k, m.v]))
  const withMicros = () => ({ ...f, per100: { ...f.per100, ...(Object.keys(microsObj).length ? { micros: microsObj } : { micros: undefined }) } })

  const save = async () => {
    if (!f.name.trim()) { setError(nt('Give the food a name first.')); return }
    setSaving(true); setError(null)
    try {
      const r = await rpc('foods.save', { food: foodPayload(withMicros()) })
      for (const p of stale) rpc('photos.delete', { id: p }).catch(() => {})
      setStale([])
      useUI.getState().toast(nt('Saved'))
      setSaved(r)
      if (isNew) nav('/food/foods/' + r.id, { replace: true, state: { saved: true, date: loc.state?.date, meal: loc.state?.meal } })
      else setF(foodFromDraft(r))
    } catch (e) { setError(msg(e)) }
    setSaving(false)
  }
  const act = async (fn, after) => { try { after(await fn()) } catch (e) { setError(msg(e)) } }
  const showSaved = saved || loc.state?.saved
  const sv = tableServing(f)

  return <div className="narrow nu-foodedit">
    <DetailHeader title={isNew ? nt('New food') : f.name || nt('Food')} to="/food/foods"
      actions={!isNew && <button className="iconbtn" aria-pressed={!!f.favourite} aria-label={f.favourite ? nt('Remove from favourites') : nt('Add to favourites')}
        onClick={() => act(() => rpc('foods.favourite', { id: f.id, favourite: !f.favourite }), r => set('favourite', r.favourite))}><Icon name={f.favourite ? 'starFill' : 'star'} /></button>} />
    {loc.state?.note && <p className="nu-note" role="note">{loc.state.note}</p>}
    {isNew && draft && hasValues(draft) && <p className="nu-note" role="note">{nt('These values were read from a pack or a product database, not typed by you. Check them against the pack, then switch Verified on and save.')}</p>}
    {showSaved && !isNew && <div className="nu-note" role="status">{nt('Saved.')}{' '}
      <button className="btn xs tinted" onClick={() => openQuickAdd({ date: loc.state?.date, meal: loc.state?.meal, foodId: f.id })}>{nt('Log it now')}</button></div>}
    {error && <div className="nu-error" role="alert">{error}</div>}
    {f.archived && <p className="nu-note">{nt('This food is archived. It stays in your diary but is hidden from searches.')}</p>}

    <section className="card nu-form" aria-labelledby="fe-basics">
      <h2 id="fe-basics" className="nu-h2">{nt('The food')}</h2>
      <label className="nu-label">{nt('Name')}<TextField value={f.name} onChange={e => set('name', e.target.value)} maxLength={120} /></label>
      <div className="nu-grid2">
        <label className="nu-label">{nt('Brand')}<TextField value={f.brand} onChange={e => set('brand', e.target.value)} maxLength={80} /></label>
        <label className="nu-label">{nt('Shop')}<TextField value={f.retailer} onChange={e => set('retailer', e.target.value)} maxLength={80} /></label>
        <label className="nu-label">{nt('Category')}<TextField value={f.category} onChange={e => set('category', e.target.value)} maxLength={60} /></label>
        <label className="nu-label">{nt('Barcode')}<TextField inputMode="numeric" value={f.barcode} onChange={e => set('barcode', e.target.value)} maxLength={32} /></label>
      </div>
      <div className="nu-edit-row">
        <MenuButton title={nt('Kind')} value={f.kind} options={KINDS.map(([v, l]) => ({ value: v, label: nt(l) }))} onChange={v => set('kind', v)} />
        <Segmented value={f.basis} onChange={v => set('basis', v)} options={[{ value: 'g', label: nt('Solid (g)') }, { value: 'ml', label: nt('Liquid (ml)') }]} />
      </div>
    </section>

    <section className="card nu-form" aria-labelledby="fe-nut">
      <h2 id="fe-nut" className="nu-h2">{nt('Nutrition per 100 {0}', unit)}</h2>
      <p className="muted small">{nt('Copy these from the pack. Leave a box empty if the pack does not say: unknown is not the same as zero.')}</p>
      <div className="nu-grid2">
        {NUTRIENTS.map(k => <label key={k} className="nu-label">
          <span>{nt(LABELS[k])} <span className="muted">{UNIT[k] || 'g'}</span>
            {estimated.has(k) && <span className="nu-est" title={nt('worked out from another value')}>{nt('est.')}</span>}</span>
          <NumberField className="field" nullable value={f.per100[k]} onChange={v => setNut(k, v)} />
          {f.per100[k] == null && <span className="nu-missing small">{nt('unknown')}</span>}
        </label>)}
      </div>
      {warnings.length > 0 && <ul className="nu-warn" role="alert">{warnings.map(w => <li key={w}>{w}</li>)}</ul>}
      {missing.length > 0 && missing.length < NUTRIENTS.length && <p className="small nu-flag">{nt('Unknown: {0}. Totals that include this food will say they are at least that much.', missing.map(k => nt(LABELS[k]).toLowerCase()).join(', '))}</p>}
      <details className="nu-details">
        <summary>{nt('Vitamins and minerals (optional)')}</summary>
        {micros.map((m, i) => <div key={i} className="nu-inline">
          <TextField aria-label={nt('Name of nutrient {0}', i + 1)} placeholder="vitaminC_mg" value={m.k} onChange={e => setMicros(r => r.map((x, j) => j === i ? { ...x, k: e.target.value } : x))} />
          <NumberField className="field" nullable aria-label={nt('Amount of nutrient {0}', i + 1)} value={m.v} onChange={v => setMicros(r => r.map((x, j) => j === i ? { ...x, v } : x))} />
          <button type="button" className="iconbtn" onClick={() => setMicros(r => r.filter((_, j) => j !== i))} aria-label={nt('Remove nutrient {0}', i + 1)}><Icon name="xmark" /></button>
        </div>)}
        <p className="muted small">{nt('Per 100 {0}. Use letters, numbers and underscores in the name, for example iron_mg.', unit)}</p>
        <button type="button" className="btn tinted sm" onClick={() => setMicros(r => [...r, { k: '', v: null }])}>{nt('Add a nutrient')}</button>
      </details>
    </section>

    <section className="card nu-form" aria-labelledby="fe-serv">
      <h2 id="fe-serv" className="nu-h2">{nt('Servings')}</h2>
      <p className="muted small">{nt('The portions you actually use: a scoop, a slice, a wrap. "Weigh each time" is for things you weigh on the day.')}</p>
      {f.servings.map((s, i) => <div key={i} className="nu-serving">
        <div className="nu-inline">
          <label className="nu-label nu-grow">{nt('Name')}<TextField value={s.name} onChange={e => setServing(i, { name: e.target.value })} maxLength={40} /></label>
          <label className="nu-label nu-w90">{nt('Weight ({0})', unit)}<NumberField className="field" nullable value={s.amount} onChange={v => setServing(i, { amount: v })} /></label>
          <button type="button" className="iconbtn" onClick={() => set('servings', f.servings.filter((_, j) => j !== i))} aria-label={nt('Remove serving {0}', s.name || i + 1)}><Icon name="trash" /></button>
        </div>
        <div className="nu-switchrow"><span id={'fe-var-' + i}>{nt('Weigh each time')}</span>
          <Switch aria-labelledby={'fe-var-' + i} checked={!!s.variable} onChange={v => setServing(i, { variable: v })} /></div>
        {s.amount > 0 && !s.variable && <div className="small muted"><Macros totals={scale(f.per100, s.amount)} /></div>}
      </div>)}
      <div className="chips wrap">
        <button type="button" className="chip" onClick={() => set('servings', [...f.servings, { name: '', amount: null, variable: false }])}>{nt('Add a serving')}</button>
        {[nt('scoop'), nt('slice'), nt('tablespoon')].map(n => <button type="button" key={n} className="chip" onClick={() => set('servings', [...f.servings, { name: n, amount: null, variable: false }])}>{n}</button>)}
        {f.packageSize > 0 && <button type="button" className="chip" onClick={() => set('servings', [...f.servings, { name: nt('pack'), amount: f.packageSize, variable: false }])}>{nt('whole pack')}</button>}
      </div>
    </section>

    <section className="card nu-form" aria-labelledby="fe-pack">
      <h2 id="fe-pack" className="nu-h2">{nt('Pack and price')}</h2>
      <div className="nu-grid2">
        <label className="nu-label">{nt('Pack size ({0})', unit)}<NumberField className="field" nullable value={f.packageSize} onChange={v => set('packageSize', v)} /></label>
        <label className="nu-label">{nt('Price per pack {0}', currency ? '(' + currency + ')' : '')}<NumberField className="field" nullable value={f.price} onChange={v => set('price', v)} /></label>
      </div>
    </section>

    <section className="card nu-form" aria-labelledby="fe-preview">
      <h2 id="fe-preview" className="nu-h2">{nt('What a portion gives')}</h2>
      <NutritionTable per100={f.per100} basis={f.basis} serving={sv} packageSize={f.packageSize} estimated={[...estimated]} />
    </section>

    <section className="card nu-form" aria-labelledby="fe-more">
      <h2 id="fe-more" className="nu-h2">{nt('Details')}</h2>
      <ChipInput label={nt('Other names (for search)')} values={f.aliases} onChange={v => set('aliases', v)} />
      <label className="nu-label">{nt('Notes')}<TextArea value={f.notes} onChange={e => set('notes', e.target.value)} maxLength={500} /></label>
      <div className="nu-edit-row"><span className="nu-label-text">{nt('Where the values came from')}</span>
        <MenuButton title={nt('Source')} value={f.source} options={SOURCES.map(([v, l]) => ({ value: v, label: nt(l) }))} onChange={v => set('source', v)} /></div>
      <div className="nu-switchrow nu-verify"><span id="fe-ver">{nt('Verified: I checked these values against the pack')}</span>
        <Switch aria-labelledby="fe-ver" checked={!!f.verified} onChange={v => set('verified', v)} /></div>
      <div className="nu-grid2">
        <PhotoSlot kind="product" label={nt('Product photo')} id={f.productPhoto} onChange={id => photo('productPhoto', id)} />
        <PhotoSlot kind="label" label={nt('Label photo')} id={f.labelPhoto} onChange={id => photo('labelPhoto', id)} />
      </div>
    </section>

    <div className="nu-foot">
      <button className="btn primary" onClick={save} disabled={saving}>{saving ? nt('Saving...') : isNew ? nt('Save food') : nt('Save changes')}</button>
    </div>
    {!isNew && <div className="nu-actions">
      <button className="btn tinted" onClick={() => act(() => rpc('foods.duplicate', { id: f.id }), r => nav('/food/foods/' + r.id))}><Icon name="copy" /><span>{nt('Duplicate')}</span></button>
      <button className="btn tinted" onClick={() => act(() => rpc('foods.archive', { id: f.id, archived: !f.archived }), r => { set('archived', r.archived); useUI.getState().toast(r.archived ? nt('Archived') : nt('Restored')) })}>
        <span>{f.archived ? nt('Restore from archive') : nt('Archive')}</span></button>
    </div>}
  </div>
}
