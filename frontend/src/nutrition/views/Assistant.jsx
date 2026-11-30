// The food assistant: say what you ate (or show a photo), check what it understood, confirm.
// The AI picks foods and quantities; the numbers are the server's. Without an AI, everything else
// in the Food area works, and this page says so and points at the manual ways.
import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import DateField from '../../components/DateField.jsx'
import { MenuButton, TextArea } from '../../components/ui.jsx'
import { fmtDate } from '../../lib/format.js'
import { rpc, rpcAi } from '../api.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { addDays, compressPhoto, defaultMeal, mealName, msg, todayISO } from '../util.js'
import { DetailHeader } from '../components/Header.jsx'
import NuLabel from '../components/NuLabel.jsx'
import { ProposalList, MealEstimateList } from '../components/AiConfirm.jsx'
import { copied, logItems } from '../components/logging.jsx'
import { openQuickAdd } from '../components/QuickAdd.jsx'

export default function Assistant() {
  const nav = useNavigate()
  const loc = useLocation()
  const ai = useRpc('ai.status')
  const settings = useRpc('settings.get')
  const [date, setDate] = useState(() => /^\d{4}-\d{2}-\d{2}$/.test(loc.state?.date || '') ? loc.state.date : todayISO())
  const [text, setText] = useState('')
  const [recipeText, setRecipeText] = useState('')
  const [mealPick, setMealPick] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [answer, setAnswer] = useState(null)   // { kind: 'log' | 'meal', r, n }
  const [done, setDone] = useState(null)
  const photo = useRef(null)
  const n = useRef(0)
  const meals = settings.data?.meals
  const meal = mealPick || (answer?.kind === 'log' && answer.r.meal) || defaultMeal(meals)
  const mealOpts = (meals || []).filter(m => m.on || m.id === meal).map(m => ({ value: m.id, label: m.name }))
  const off = ai.data && !ai.data.available

  const run = async (fn, keep) => {
    setBusy(true); setError(null); setDone(null); if (!keep) setAnswer(null)
    try { await fn() } catch (e) { setError(e.code === 'ai-no-vision' ? nt('The AI you have set up cannot read pictures. Describe the meal in words, or add it with Quick add.') : msg(e)) }
    setBusy(false)
  }

  const copyRepeat = async rep => {
    const r = await rpc('diary.copy', { fromDate: addDays(date, -rep.daysAgo), ...(rep.meal ? { fromMeal: rep.meal } : {}), toDate: date, ...(rep.meal || mealPick ? { toMeal: mealPick || rep.meal } : {}) })
    copied(r, nt('Copied {0} items from {1}', r.entries?.length ?? 0, fmtDate(addDays(date, -rep.daysAgo), true)))
    setAnswer(null); setDone(nt('Copied. It is in your diary.'))
  }
  const ask = () => run(async () => {
    const r = await rpcAi('ai.log', { text: text.trim(), date, ...(mealPick ? { meal: mealPick } : {}) })
    if (r.instant && (r.proposal || []).length && r.proposal.every(p => p.status === 'ok')) {
      await logItems({ date, meal: mealPick || r.meal || meal, items: r.proposal.map(p => p.item), source: 'ai', where: mealName(meals, mealPick || r.meal || meal) })
      setDone(nt('Logged. You can undo it from the message at the bottom.')); setText(''); return
    }
    if (r.instant && r.repeat && !(r.proposal || []).length) { await copyRepeat(r.repeat); return }
    setAnswer({ kind: 'log', r, n: ++n.current })
  })
  const askPhoto = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    run(async () => setAnswer({ kind: 'meal', r: await rpcAi('ai.meal', { image: await compressPhoto(file), ...(text.trim() ? { text: text.trim() } : {}) }), n: ++n.current }))
  }
  const confirm = (items, source) => run(async () => {
    await logItems({ date, meal, items, source, where: mealName(meals, meal) })
    setAnswer(null); setDone(nt('Logged to {0}.', mealName(meals, meal))); setText('')
  }, true)
  const makeRecipe = () => run(async () => {
    const r = await rpcAi('ai.recipe', { text: recipeText.trim() })
    nav('/food/recipes/new', { state: { draft: r.draft, unmatched: r.unmatched } })
  })

  return <div className="narrow nu-assistant">
    <DetailHeader title={nt('Food assistant')} sub={nt('Say what you ate, or show it.')} to="/food" />
    {off && <section className="card" role="note">
      <h2 className="nu-h2">{nt('The AI is not set up')}</h2>
      <p>{nt('An admin can turn it on under Admin, AI Coach. Until then you can still log food yourself, and everything here works without it.')}</p>
      <div className="nu-inline">
        <button className="btn primary sm" onClick={() => openQuickAdd({ date })}><Icon name="plus" /><span>{nt('Quick add')}</span></button>
        <button className="btn tinted sm" onClick={() => nav('/food/foods')}>{nt('My foods')}</button>
        <button className="btn tinted sm" onClick={() => nav('/food/foods/new')}>{nt('New food')}</button>
      </div>
    </section>}
    {ai.error && <div className="nu-error" role="alert">{ai.error.message}</div>}

    {!off && <section className="card nu-form" aria-labelledby="as-ask">
      <h2 id="as-ask" className="nu-h2">{nt('What did you have?')}</h2>
      <NuLabel className="nu-sr-label" label={nt('Describe your meal')}>
        <TextArea value={text} onChange={e => setText(e.target.value)} maxLength={1000}
          placeholder={nt('I had 150 g of chicken breast, 100 g of pasta and 30 g of cheddar. Or: log the same lunch I had yesterday.')} />
      </NuLabel>
      <div className="nu-edit-row">
        <DateField compact value={date} onChange={d => d && setDate(d)} label={nt('Day')} />
        <MenuButton title={nt('Meal')} value={meal} options={mealOpts.length ? mealOpts : [{ value: meal, label: mealName(meals, meal) }]} onChange={setMealPick} />
      </div>
      <input ref={photo} type="file" accept="image/*" capture="environment" hidden aria-label={nt('Photo of a meal')} onChange={askPhoto} />
      <button className="btn primary" disabled={busy || !text.trim()} onClick={ask}>{busy ? nt('Thinking...') : nt('Work it out')}</button>
      <button className="btn tinted" disabled={busy} onClick={() => photo.current?.click()}><Icon name="camera" /><span>{nt('Photo of a meal')}</span></button>
      <p className="muted small">{ai.data?.sends} {nt('Photos of a meal give rough estimates only.')}</p>
    </section>}

    <div aria-live="polite">
      {busy && <p className="muted" role="status" aria-busy="true">{nt('Working on it...')}</p>}
      {error && <div className="nu-error" role="alert">{error}</div>}
      {done && <p className="nu-note" role="status">{done} <button className="btn xs tinted" onClick={() => nav('/food', { state: { date } })}>{nt('Back to the diary')}</button></p>}
    </div>

    {answer?.kind === 'log' && <section className="card" aria-labelledby="as-res" key={answer.n}>
      <h2 id="as-res" className="nu-h2">{nt('Is this right?')}</h2>
      {answer.r.question && <p className="nu-note" role="note">{answer.r.question}</p>}
      {answer.r.repeat && <div className="nu-note">
        <p>{nt('Copy {0} from {1}?', answer.r.repeat.meal ? mealName(meals, answer.r.repeat.meal).toLowerCase() : nt('the whole day'), fmtDate(addDays(date, -answer.r.repeat.daysAgo), true))}</p>
        <button className="btn tinted sm" disabled={busy} onClick={() => run(() => copyRepeat(answer.r.repeat))}>{nt('Copy it')}</button>
      </div>}
      {(answer.r.proposal || []).length > 0 ? <ProposalList proposal={answer.r.proposal} busy={busy} onConfirm={items => confirm(items, 'ai')} />
        : !answer.r.repeat && <p className="muted">{nt('It did not find any food in that. Try again with amounts, or use Quick add.')}</p>}
    </section>}
    {answer?.kind === 'meal' && <section className="card" aria-labelledby="as-meal" key={answer.n}>
      <h2 id="as-meal" className="nu-h2">{nt('Estimated from your photo')}</h2>
      <MealEstimateList result={answer.r} busy={busy} onConfirm={items => confirm(items, 'photo')} />
    </section>}

    {!off && <details className="card nu-details">
      <summary>{nt('Create a recipe from a description')}</summary>
      <NuLabel label={nt('Describe the recipe: the ingredients with amounts, and how many it makes')}>
        <TextArea value={recipeText} onChange={e => setRecipeText(e.target.value)} maxLength={2000} /></NuLabel>
      <button className="btn tinted" disabled={busy || !recipeText.trim()} onClick={makeRecipe}>{nt('Draft the recipe')}</button>
      <p className="muted small">{nt('You get a draft to check and edit. Nothing is saved until you save it.')}</p>
    </details>}
  </div>
}
