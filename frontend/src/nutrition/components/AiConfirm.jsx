// The confirmation lists after the AI answers. The AI only says which food and how much; every
// number shown here is the server's (ResolvedItem.totals) or the shared core's. Nothing is saved
// until Confirm, and an item that needs a decision cannot be ticked until it has one.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, NumberField } from '../../components/ui.jsx'
import { scale, sum } from '../../../../api/nutrition/core/nutrients.js'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { defaultChoice, msg, previewTotals, toItem, unitOptions } from '../util.js'
import Macros, { kcalText } from './Macros.jsx'
import QtyRow from './QtyRow.jsx'
import { pickFood } from './FoodPicker.jsx'

/** Start a unit choice from what the AI said (a serving, grams), else the food's usual one. */
export function seedChoice(food, item) {
  const q = Number(item?.quantity)
  if (!(q > 0)) return defaultChoice(food)
  const opts = unitOptions(food)
  if (item.unit === 'g' || item.unit === 'ml') return { key: 'base', qty: q }
  if (item.unit === 'kg' || item.unit === 'l') return { key: 'base', qty: q * 1000 }
  if (item.unit === 'package' && opts.some(o => o.key === 'pkg')) return { key: 'pkg', qty: q }
  const s = opts.find(o => o.servingId && o.servingId === item.servingId) || opts.find(o => o.unit === 'serving')
  return s ? { key: s.key, qty: q } : defaultChoice(food)
}

const STATUS = { ok: 'Matched', ambiguous: 'Which one?', unmatched: 'Not found', 'needs-quantity': 'How much?' }

/** Log-by-text proposals. Calls onConfirm(items) with the ticked, resolved items. */
export function ProposalList({ proposal, busy, onConfirm, confirmLabel }) {
  const [rows, setRows] = useState(() => proposal.map(r => ({ r, on: r.status === 'ok', food: null, choice: null, error: null })))
  const patch = (i, p) => setRows(rs => rs.map((x, j) => j === i ? { ...x, ...p } : x))
  const pick = async (i, id) => {
    try { const food = typeof id === 'object' ? id : await rpc('foods.get', { id }); patch(i, { food, choice: seedChoice(food, rows[i].r.item), on: true, error: null }) }
    catch (e) { patch(i, { error: msg(e) }) }
  }
  // A "how much?" item already knows its food: load it so the amount can be asked.
  useEffect(() => { rows.forEach((x, i) => { if (x.r.status === 'needs-quantity' && x.r.item?.foodId) pick(i, x.r.item.foodId) }) }, [])   // eslint-disable-line

  const ready = x => x.on && (x.r.status === 'ok' ? !!x.r.item : x.food && x.choice?.qty > 0)
  const itemOf = x => x.r.status === 'ok' ? x.r.item : toItem(x.food, x.choice)
  const totalsOf = x => x.r.status === 'ok' ? x.r.totals : previewTotals(x.food, x.choice)?.totals
  const chosen = rows.filter(ready)
  const total = chosen.length ? sum(chosen.map(totalsOf).filter(Boolean)) : null

  return <div className="nu-proposal">
    <ul className="nu-list">
      {rows.map((x, i) => <li key={i} className={'nu-prop' + (x.on ? ' on' : '')}>
        <div className="nu-prop-head">
          <Check checked={x.on} onChange={on => patch(i, { on: on && (x.r.status === 'ok' || !!x.food) })} label={nt('Include "{0}"', x.r.said || x.r.name)} size={26} />
          <div className="nu-grow">
            <div className="nu-row-title">{x.food?.name || x.r.name || x.r.said}</div>
            <div className="muted small">{nt('You said "{0}"', x.r.said)} · <span className={'nu-status ' + x.r.status}>{x.food ? nt('Chosen') : nt(STATUS[x.r.status] || x.r.status)}</span>
              {x.r.status === 'ok' && x.r.verified === false && <span className="nu-badge">{nt('Unchecked food')}</span>}</div>
          </div>
        </div>
        {x.r.status === 'ok' && <div className="small nu-prop-nums">{x.r.portionLabel} · <Macros totals={x.r.totals} /></div>}
        {x.r.status !== 'ok' && !x.food && <Resolve x={x} onPick={id => pick(i, id)} />}
        {x.r.status !== 'ok' && x.food && <div className="nu-cand-body"><QtyRow food={x.food} value={x.choice} onChange={choice => patch(i, { choice })} /></div>}
        {x.error && <div className="nu-error" role="alert">{x.error}</div>}
      </li>)}
    </ul>
    <button className="btn primary" disabled={!chosen.length || busy} onClick={() => onConfirm(chosen.map(itemOf))}>
      {confirmLabel || (chosen.length === 1 ? nt('Log 1 item') : nt('Log {0} items', chosen.length))}{total ? ' · ' + kcalText(total) : ''}
    </button>
  </div>
}

function Resolve({ x, onPick }) {
  const nav = useNavigate()
  const { r } = x
  const cands = r.candidates || []
  return <div className="nu-resolve">
    {cands.length > 0 && <div className="chips wrap" role="group" aria-label={nt('Choices for "{0}"', r.said)}>
      {cands.map(c => <button key={c.id} className="chip" onClick={() => onPick(c.id)}>{c.name}{c.brand ? ' · ' + c.brand : ''}</button>)}
    </div>}
    <div className="nu-inline">
      <button className="btn tinted sm" onClick={async () => { const f = await pickFood({ title: nt('Which food is "{0}"?', r.said) }); if (f) onPick(f) }}>{nt('Search my foods')}</button>
      {r.status === 'unmatched' && <button className="btn tinted sm" onClick={() => nav('/food/foods/new', { state: { draft: { name: r.said } } })}>{nt('Create this food')}</button>}
    </div>
  </div>
}

/** A photo of a meal: rough estimates, labelled as such, with the weights editable. */
export function MealEstimateList({ result, busy, onConfirm }) {
  const [rows, setRows] = useState(() => (result.items || []).map(i => ({ i, on: true, grams: i.grams })))
  const patch = (k, p) => setRows(rs => rs.map((x, j) => j === k ? { ...x, ...p } : x))
  const totalsOf = x => (x.grams > 0 && x.i.per100 ? scale(x.i.per100, x.grams) : null)
  const itemOf = x => x.i.foodId ? { foodId: x.i.foodId, quantity: x.grams, unit: 'g' } : { estimate: { name: x.i.name, grams: x.grams, per100: x.i.per100 } }
  const chosen = rows.filter(x => x.on && x.grams > 0)
  const total = chosen.length ? sum(chosen.map(totalsOf).filter(Boolean)) : null
  return <div className="nu-proposal">
    <p className="nu-note" role="note">{result.caveat || nt('This is a guess from a photo.')} {nt('Weights and ingredients are estimates, so these numbers are rough. Correct the weights you know.')}</p>
    <ul className="nu-list">
      {rows.map((x, k) => <li key={k} className={'nu-prop' + (x.on ? ' on' : '')}>
        <div className="nu-prop-head">
          <Check checked={x.on} onChange={on => patch(k, { on })} label={nt('Include {0}', x.i.name)} size={26} />
          <div className="nu-grow"><div className="nu-row-title">{x.i.name} <span className="nu-badge">{nt('Estimate')}</span></div>
            {x.i.confidence != null && x.i.confidence < 0.5 && <div className="small nu-flag">{nt('The AI is not sure about this one.')}</div>}</div>
        </div>
        <div className="nu-qty"><div className="nu-qty-ctl">
          <NumberField className="field nu-w90" nullable aria-label={nt('Weight of {0} in grams', x.i.name)} value={x.grams} onChange={v => patch(k, { grams: v })} /><span className="nu-unit">g</span></div>
          <div className="small nu-qty-tot">{totalsOf(x) ? <Macros totals={totalsOf(x)} /> : <span className="muted">{nt('No estimate for this weight.')}</span>}</div></div>
      </li>)}
    </ul>
    <button className="btn primary" disabled={!chosen.length || busy} onClick={() => onConfirm(chosen.map(itemOf))}>
      {chosen.length === 1 ? nt('Log 1 estimated item') : nt('Log {0} estimated items', chosen.length)}{total ? ' · ' + kcalText(total) : ''}
    </button>
  </div>
}
