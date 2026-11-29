// How much of a food: a stepper (quarters and halves for servings, 5 or 10 for g and ml), the unit
// (g or ml, each serving, the pack) and the totals for exactly that, from the shared core.
// Controlled: `value` is { key, qty } (util.js unitOptions / defaultChoice).
import { MenuButton, Stepper } from '../../components/ui.jsx'
import { nt } from '../i18n.js'
import { previewTotals, stepQty, unitOptions } from '../util.js'
import Macros from './Macros.jsx'

export default function QtyRow({ food, value, onChange, showTotals = true }) {
  const opts = unitOptions(food)
  const cur = opts.find(o => o.key === value.key) || opts[0]
  const p = showTotals ? previewTotals(food, value) : null
  const setKey = key => onChange({ key, qty: key === 'base' ? 100 : 1 })
  return <div className="nu-qty">
    <div className="nu-qty-ctl">
      <Stepper value={value.qty} min={0} ariaLabel={nt('amount of {0}', food.name)}
        onStep={(v, _s, dir) => stepQty(cur.key, v, dir)} onChange={qty => onChange({ ...value, qty })} />
      {opts.length > 1
        ? <MenuButton title={nt('Unit')} value={cur.key} options={opts.map(o => ({ value: o.key, label: o.label }))} onChange={setKey} />
        : <span className="nu-unit">{cur.label}</span>}
    </div>
    {showTotals && <div className="nu-qty-tot small" aria-live="polite">
      {p ? <><Macros totals={p.totals} />{cur.key !== 'base' && <span className="muted"> · {nt('{0} {1}', Math.round(p.amount * 10) / 10, food.basis === 'ml' ? 'ml' : 'g')}</span>}</>
        : <span className="muted">{value.qty > 0 ? nt('Cannot work out the totals for this choice.') : nt('Enter an amount.')}</span>}
    </div>}
  </div>
}
