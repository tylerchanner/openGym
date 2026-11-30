// Food settings: targets, meals, preferences, AI, pantry stock, currency, and your data.
// One Save for the settings; export and import act at once.
import { useEffect, useState } from 'react'
import Icon from '../../components/Icon.jsx'
import { MenuButton, NumberField, Segmented, Switch, TextArea, TextField } from '../../components/ui.jsx'
import { confirmSheet } from '../../sheets.jsx'
import { useUI } from '../../store/useUI.js'
import { download, rpc } from '../api.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { DEFAULT_MEALS, msg } from '../util.js'
import { DetailHeader } from '../components/Header.jsx'
import NuLabel from '../components/NuLabel.jsx'
import ChipInput from '../components/ChipInput.jsx'

const TARGETS = [['kcal', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g'], ['fibre', 'Fibre', 'g']]
const BUILT_IN = new Set(DEFAULT_MEALS.map(m => m.id))
const slug = (name, taken) => {
  const base = 'm-' + (String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'meal')
  let id = base, n = 2
  while (taken.has(id)) id = base + '-' + n++
  return id
}

/** Fill the shape the form edits from whatever the server holds. */
export function formFrom(s) {
  const tg = s?.targets || {}
  return {
    targets: { mode: tg.mode === 'split' ? 'split' : 'same', rest: { ...(tg.rest || {}) }, training: { ...(tg.training || {}) }, exerciseCalories: !!tg.exerciseCalories },
    meals: (s?.meals?.length ? s.meals : DEFAULT_MEALS).map(m => ({ ...m })),
    preferences: { goals: [], likes: [], dislikes: [], avoid: [], notes: '', mealsPerDay: null, highProtein: false, ...(s?.preferences || {}) },
    ai: { instantLog: false, keepPhotos: false, ...(s?.ai || {}) },
    stock: { mode: s?.stock?.mode || 'off' },
    currency: s?.currency || 'GBP',
  }
}

export default function NutritionSettings() {
  const res = useRpc('settings.get')
  const ai = useRpc('ai.status')
  const [f, setF] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [newMeal, setNewMeal] = useState('')
  useEffect(() => { if (res.data && !dirty) setF(formFrom(res.data)) }, [res.data])   // eslint-disable-line

  if (!f) return <div className="narrow">
    <DetailHeader title={nt('Food settings')} to="/food" />
    {res.error ? <div className="nu-error" role="alert">{res.error.message}<button className="btn xs tinted" onClick={res.reload}>{nt('Try again')}</button></div> : <div className="nu-loading" aria-busy="true" />}
  </div>

  const upd = fn => { setF(s => fn(structuredClone(s))); setDirty(true); setStatus(null) }
  const setTarget = (set, k, v) => upd(s => { s.targets[set][k] = v; return s })
  const setMeal = (i, p) => upd(s => { Object.assign(s.meals[i], p); return s })
  const moveMeal = (i, d) => upd(s => { const j = i + d; if (j >= 0 && j < s.meals.length) [s.meals[i], s.meals[j]] = [s.meals[j], s.meals[i]]; return s })
  const addMeal = () => {
    const name = newMeal.trim()
    if (!name) return
    upd(s => { s.meals.push({ id: slug(name, new Set(s.meals.map(m => m.id))), name, on: true }); return s })
    setNewMeal('')
  }
  const pick = k => v => upd(s => { s.preferences[k] = v; return s })

  const save = async () => {
    setSaving(true); setError(null)
    try {
      const out = await rpc('settings.set', { patch: { targets: f.targets, meals: f.meals, preferences: f.preferences, ai: f.ai, stock: f.stock, currency: f.currency.trim().toUpperCase() || 'GBP' } })
      res.setData(out); setF(formFrom(out)); setDirty(false); setStatus(nt('Saved.'))
    } catch (e) { setError(msg(e)) }
    setSaving(false)
  }
  const tgSets = f.targets.mode === 'split' ? [['rest', nt('Rest days')], ['training', nt('Training days')]] : [['rest', nt('Every day')]]

  return <div className="narrow nu-settings">
    <DetailHeader title={nt('Food settings')} to="/food" />
    {error && <div className="nu-error" role="alert">{error}</div>}

    <section className="card nu-form" aria-labelledby="ns-t">
      <h2 id="ns-t" className="nu-h2">{nt('Daily targets')}</h2>
      <p className="muted small">{nt('Your diary shows what you have eaten against these, and what is left. Leave one empty to skip it.')}</p>
      <Segmented value={f.targets.mode} onChange={v => upd(s => { s.targets.mode = v; if (v === 'split' && !Object.values(s.targets.training).some(x => x != null)) s.targets.training = { ...s.targets.rest }; return s })}
        options={[{ value: 'same', label: nt('Same every day') }, { value: 'split', label: nt('Training and rest days') }]} />
      {f.targets.mode === 'split' && <p className="muted small">{nt('A training day is a day with a workout logged in openGym, or with a routine planned for it in your weekly plan.')}</p>}
      {tgSets.map(([set, title]) => <fieldset key={set} className="nu-fieldset">
        <legend>{title}</legend>
        <div className="nu-grid3">
          {TARGETS.map(([k, label, unit]) => <NuLabel key={k} label={<>{nt(label)} <span className="muted">{unit}</span></>}>
            <NumberField className="field" nullable value={f.targets[set][k] ?? null} onChange={v => setTarget(set, k, v)} /></NuLabel>)}
        </div>
      </fieldset>)}
      <div className="nu-switchrow"><span id="ns-ex">{nt('Add exercise calories to my allowance')}</span>
        <Switch aria-labelledby="ns-ex" checked={f.targets.exerciseCalories} onChange={v => upd(s => { s.targets.exerciseCalories = v; return s })} /></div>
      <p className="muted small">{nt('Off by default. Calorie estimates from workouts are rough, and eating them back can hide a deficit you meant to keep.')}</p>
    </section>

    <section className="card nu-form" aria-labelledby="ns-m">
      <h2 id="ns-m" className="nu-h2">{nt('Meals')}</h2>
      <p className="muted small">{nt('The sections of your diary. Switch off the ones you skip, such as breakfast. A meal with entries always shows.')}</p>
      <ul className="nu-list">
        {f.meals.map((m, i) => <li key={m.id} className="nu-mealrow">
          <TextField aria-label={nt('Name of meal {0}', i + 1)} value={m.name} onChange={e => setMeal(i, { name: e.target.value })} maxLength={30} />
          <button className="iconbtn" onClick={() => moveMeal(i, -1)} disabled={i === 0} aria-label={nt('Move {0} up', m.name)}><Icon name="chevronUp" /></button>
          <button className="iconbtn" onClick={() => moveMeal(i, 1)} disabled={i === f.meals.length - 1} aria-label={nt('Move {0} down', m.name)}><Icon name="chevronDown" /></button>
          <Switch aria-label={nt('Show {0}', m.name)} checked={!!m.on} onChange={v => setMeal(i, { on: v })} />
          {!BUILT_IN.has(m.id) && <button className="iconbtn" onClick={() => upd(s => { s.meals.splice(i, 1); return s })} aria-label={nt('Remove {0}', m.name)}><Icon name="trash" /></button>}
        </li>)}
      </ul>
      <div className="nu-inline">
        <TextField aria-label={nt('New meal name')} placeholder={nt('Add a meal, e.g. Pre-workout')} value={newMeal} onChange={e => setNewMeal(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMeal() } }} maxLength={30} />
        <button className="btn tinted sm" onClick={addMeal} disabled={!newMeal.trim()}>{nt('Add')}</button>
      </div>
    </section>

    <section className="card nu-form" aria-labelledby="ns-p">
      <h2 id="ns-p" className="nu-h2">{nt('Your preferences')}</h2>
      <p className="muted small">{nt('Used when you ask what to eat, and given to the AI if you turn it on for that. Nothing is filled in for you.')}</p>
      <ChipInput label={nt('Goals')} values={f.preferences.goals} onChange={pick('goals')} />
      <ChipInput label={nt('Foods you like')} values={f.preferences.likes} onChange={pick('likes')} />
      <ChipInput label={nt('Foods you dislike')} values={f.preferences.dislikes} onChange={pick('dislikes')} />
      <ChipInput label={nt('Foods to avoid')} values={f.preferences.avoid} onChange={pick('avoid')} />
      <NuLabel label={nt('Anything else')}><TextArea value={f.preferences.notes || ''} onChange={e => pick('notes')(e.target.value)} maxLength={500} /></NuLabel>
      <NuLabel className="nu-w140" label={nt('Meals a day')}><NumberField className="field" decimal={false} nullable value={f.preferences.mealsPerDay} onChange={pick('mealsPerDay')} /></NuLabel>
      <div className="nu-switchrow"><span id="ns-hp">{nt('Favour high-protein suggestions')}</span>
        <Switch aria-labelledby="ns-hp" checked={!!f.preferences.highProtein} onChange={pick('highProtein')} /></div>
    </section>

    <section className="card nu-form" aria-labelledby="ns-a">
      <h2 id="ns-a" className="nu-h2">{nt('AI')}</h2>
      {ai.data && !ai.data.available && <p className="nu-note">{nt('The AI is not set up. An admin can turn it on under Admin, AI Coach. Everything else here works without it.')}</p>}
      <div className="nu-switchrow"><span id="ns-il">{nt('Instant logging')}</span>
        <Switch aria-labelledby="ns-il" checked={f.ai.instantLog} onChange={v => upd(s => { s.ai.instantLog = v; return s })} /></div>
      <p className="muted small">{nt('When you describe a meal using only foods you have checked, and nothing is unclear, it is logged straight away with an Undo, instead of asking you first.')}</p>
      <div className="nu-switchrow"><span id="ns-kp">{nt('Keep photos I send to the AI')}</span>
        <Switch aria-labelledby="ns-kp" checked={f.ai.keepPhotos} onChange={v => upd(s => { s.ai.keepPhotos = v; return s })} /></div>
      <p className="muted small">{nt('Off: photos are used to read the label and then dropped.')}</p>
      <p className="small">{ai.data?.sends || nt('Only what you ask it about is sent: your sentence or photo and the names of a few matching foods, never your diary history.')}{' '}
        <span className="muted">{nt('Full list: docs/nutrition/PRIVACY.md in your openGym folder.')}</span></p>
    </section>

    <section className="card nu-form" aria-labelledby="ns-s">
      <h2 id="ns-s" className="nu-h2">{nt('Pantry stock')}</h2>
      <Segmented value={f.stock.mode} onChange={v => upd(s => { s.stock.mode = v; return s })}
        options={[{ value: 'off', label: nt('Off') }, { value: 'ask', label: nt('Ask me') }, { value: 'auto', label: nt('Automatic') }]} />
      <p className="muted small">{{ off: nt('Logging food does not touch your pantry.'), ask: nt('After you log a food you have in the pantry, you are asked whether to take it off the stock.'), auto: nt('Logging a food takes it off the pantry stock by itself. Deleting the entry puts it back.') }[f.stock.mode]}</p>
    </section>

    <section className="card nu-form" aria-labelledby="ns-c">
      <h2 id="ns-c" className="nu-h2">{nt('Currency')}</h2>
      <NuLabel className="nu-w140" label={nt('Currency code')}><TextField value={f.currency} onChange={e => upd(s => { s.currency = e.target.value.toUpperCase().slice(0, 3); return s })} maxLength={3} /></NuLabel>
    </section>

    <div className="nu-foot" aria-live="polite">
      {status && <span className="nu-saved small">{status}</span>}
      <button className="btn primary" onClick={save} disabled={saving || !dirty}>{saving ? nt('Saving...') : nt('Save settings')}</button>
    </div>

    <DataSection />
  </div>
}

function DataSection() {
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const dl = (id, path, name) => async () => {
    setBusy(id); setError(null)
    try { await download(path, name) } catch (e) { setError(msg(e)) }
    setBusy(null)
  }
  const chosen = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    let data
    try { data = JSON.parse(await file.text()) } catch { setError(nt('That file is not a valid backup. Choose a JSON file exported from Food settings.')); return }
    setError(null)
    useUI.getState().openSheet(close => <ImportSheet data={data} name={file.name} close={close} onDone={setResult} onError={setError} />)
  }
  const files = [['diary', 'Diary'], ['foods', 'Foods'], ['recipes', 'Recipes'], ['pantry', 'Pantry']]
  return <section className="card nu-form" aria-labelledby="ns-d">
    <h2 id="ns-d" className="nu-h2">{nt('Your data')}</h2>
    <p className="muted small">{nt('Everything lives on your server. These are copies you can keep.')}</p>
    {error && <div className="nu-error" role="alert">{error}</div>}
    <button className="btn tinted" disabled={!!busy} onClick={dl('json', '/api/nutrition/export?format=json&what=all', 'opengym-food.json')}><Icon name="download" /><span>{nt('Export everything (JSON)')}</span></button>
    <div className="chips wrap" role="group" aria-label={nt('Export as CSV')}>
      {files.map(([w, l]) => <button key={w} className="chip" disabled={!!busy} onClick={dl(w, '/api/nutrition/export?format=csv&what=' + w, 'opengym-' + w + '.csv')}>{nt('{0} (CSV)', nt(l))}</button>)}
    </div>
    <button className="btn tinted" disabled={!!busy} onClick={dl('db', '/api/nutrition/backup', 'opengym-food.sqlite')}><Icon name="download" /><span>{nt('Download a SQLite backup')}</span></button>
    <label className="btn tinted nu-file"><Icon name="folder" /><span>{nt('Import a JSON backup')}</span>
      <input type="file" accept="application/json,.json" onChange={chosen} aria-label={nt('Import a JSON backup')} /></label>
    {result && <p className="nu-note" role="status">{nt('Imported:')} {Object.entries(result).map(([k, v]) => k + ' ' + v).join(', ') || nt('nothing new')}.</p>}
  </section>
}

function ImportSheet({ data, name, close, onDone, onError }) {
  const run = async mode => {
    close()
    try { onDone((await rpc('backup.import', { data, mode })).counts || {}) } catch (e) { onError(msg(e)) }
  }
  return <div className="sheet-body">
    <div className="sheet-title">{nt('Import {0}', name)}</div>
    <p className="muted">{nt('Merge adds what is in the file and keeps what you have. Replace removes everything in Food first, then loads the file.')}</p>
    <button className="btn primary" onClick={() => run('merge')}>{nt('Merge into my food data')}</button>
    <button className="btn danger" onClick={() => { close(); confirmSheet({ title: nt('Replace all food data?'), message: nt('Your foods, diary, recipes and pantry are removed and replaced by this file. This cannot be undone. Download a backup first if you are not sure.'), confirmText: nt('Replace everything'), danger: true, onConfirm: () => run('replace') }) }}>{nt('Replace everything')}</button>
    <button className="btn plain" onClick={close}>{nt('Cancel')}</button>
  </div>
}
