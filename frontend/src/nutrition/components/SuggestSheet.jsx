// "What should I eat?": what is left of today, a few filters, and meals that fit. Cooked portions
// you already have come first. Free text goes to the AI only when it is set up; its ideas are
// shown apart because they are not saved recipes and carry no numbers.
import { useEffect, useRef, useState } from 'react'
import { TextField } from '../../components/ui.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { ErrorLine, Loading, defaultMeal, errText, mealName, useRpcData, useSettings } from '../plan-kit.jsx'
import SuggestCard, { remainingText } from './SuggestCard.jsx'

const FILTERS = [
  ['readyNow', () => nt('Ready now'), true],
  ['maxMinutes', () => nt('Under 20 min'), 20],
  ['highProtein', () => nt('High protein'), true],
  ['batchCook', () => nt('Batch cook'), true],
  ['portable', () => nt('Portable, for work'), true],
]

const ideaText = i => (typeof i === 'string' ? { name: i } : { name: i.name || i.title || '', why: i.why || i.note || i.description || '' })

export default function SuggestSheet({ date, dayType, shut }) {
  const { meals } = useSettings()
  const ai = useRpcData('ai.status', {})
  const [on, setOn] = useState({})
  const [exclude, setExclude] = useState([])
  const [not, setNot] = useState('')
  const [text, setText] = useState('')
  const [meal, setMeal] = useState(null)
  const [state, setState] = useState({ loading: true, error: null, res: null })
  const seq = useRef(0)
  const aiOn = !!ai.data?.available
  const filters = { ...Object.fromEntries(FILTERS.filter(([k]) => on[k]).map(([k, , v]) => [k, v])), ...(exclude.length ? { exclude } : {}) }
  const key = JSON.stringify(filters)

  const run = async (extra = {}) => {
    const n = ++seq.current
    setState(s => ({ ...s, loading: true, error: null }))
    try {
      const res = await rpc('suggest', { date, dayType, filters, ...extra })
      if (n === seq.current) setState({ loading: false, error: null, res })
    } catch (e) { if (n === seq.current) setState(s => ({ ...s, loading: false, error: errText(e) })) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run() }, [key])

  const ask = () => run({ text: text.trim(), ...(aiOn ? { useAi: true } : {}) })
  const chosen = meal || defaultMeal(meals)
  const res = state.res
  const results = res?.results || []
  const prepared = results.filter(r => r.kind === 'prepared')
  const now = results.filter(r => r.kind !== 'prepared' && r.canMakeNow)
  const later = results.filter(r => r.kind !== 'prepared' && !r.canMakeNow)
  const card = r => <SuggestCard key={r.kind + r.id} s={r} date={date} meal={chosen} mealLabel={mealName(meals, chosen)} onClose={shut} />
  const addNot = () => { const w = not.trim().replace(/^not\s+/i, '').toLowerCase(); setNot(''); if (w && !exclude.includes(w)) setExclude([...exclude, w]) }

  return <div className="nu-pl-sheet nu-pl-suggest">
    <h3>{nt('What should I eat?')}</h3>
    {res?.remaining && <p className="nu-pl-remaining" aria-live="polite">{nt('Left today')}: <b>{remainingText(res.remaining) || nt('no targets set')}</b></p>}

    <div className="chips wrap" role="group" aria-label={nt('Filters')}>
      {FILTERS.map(([k, label]) => <button key={k} className={'chip' + (on[k] ? ' on' : '')} aria-pressed={!!on[k]} onClick={() => setOn(o => ({ ...o, [k]: !o[k] }))}>{label()}</button>)}
      {exclude.map(w => <button key={w} className="chip on" aria-label={nt('Remove: not {0}', w)} onClick={() => setExclude(exclude.filter(x => x !== w))}>{nt('not {0}', w)} ×</button>)}
    </div>
    <div className="nu-pl-inline">
      <TextField value={not} placeholder={nt('not ... (for example onion)')} aria-label={nt('Leave out')} onChange={e => setNot(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addNot() } }} />
      <button className="btn sm" disabled={!not.trim()} onClick={addNot}>{nt('Leave out')}</button>
    </div>

    <div className="nu-pl-inline nu-pl-ask">
      <TextField value={text} placeholder={nt('For example: I have 800 calories and 65 g of protein left')} aria-label={aiOn ? nt('Ask the assistant') : nt('Describe what you want')}
        onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && text.trim()) ask() }} />
      <button className="btn sm primary" disabled={!text.trim() || state.loading} onClick={() => ask()}>{nt('Ask')}</button>
    </div>

    <div className="chips wrap" role="group" aria-label={nt('Log to')}>
      {meals.map(m => <button key={m.id} className={'chip' + (m.id === chosen ? ' on' : '')} aria-pressed={m.id === chosen} onClick={() => setMeal(m.id)}>{m.name}</button>)}
    </div>

    <ErrorLine error={state.error} onRetry={() => run()} />
    {state.loading && <Loading what={nt('Finding meals...')} />}
    {res && !state.loading && !results.length && !res.ideas?.length && <p className="muted">{nt('Nothing fits right now. Try fewer filters.')}</p>}

    {prepared.length > 0 && <><h4>{nt('Already cooked')}</h4><ul className="nu-pl-plain">{prepared.map(card)}</ul></>}
    {now.length > 0 && <><h4>{nt('You can make now')}</h4><ul className="nu-pl-plain">{now.map(card)}</ul></>}
    {later.length > 0 && <><h4>{nt('Needs a few things')}</h4><ul className="nu-pl-plain">{later.map(card)}</ul></>}
    {res?.ideas?.length > 0 && <section className="nu-pl-ideas" aria-label={nt('Ideas from the assistant')}>
      <h4>{nt('Ideas from the assistant')}</h4>
      <p className="muted small">{nt('Ideas only: not saved, with no calorie or protein numbers. Make one into a recipe to get real values.')}</p>
      <ul className="nu-pl-plain">{res.ideas.map((i, n) => { const d = ideaText(i); return <li key={n}><b>{d.name}</b>{d.why && <span className="muted small"> {d.why}</span>}</li> })}</ul>
    </section>}
    <button className="btn plain" onClick={shut}>{nt('Close')}</button>
  </div>
}
