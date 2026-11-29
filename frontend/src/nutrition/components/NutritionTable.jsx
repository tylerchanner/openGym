// Per 100 g, per serving and per pack side by side, with every unknown value shown as unknown
// (never as 0) and every worked-out value marked. Values come from the core's scale().
import { scale } from '../../../../api/nutrition/core/nutrients.js'
import { nt } from '../i18n.js'
import { fmtNut } from './Macros.jsx'
import { kjOf } from '../util.js'

const ROWS = [
  ['kcal', 'Calories', 'kcal'], ['kj', 'Energy', 'kJ'], ['protein', 'Protein', 'g'], ['carbs', 'Carbohydrate', 'g'],
  ['sugars', 'of which sugars', 'g'], ['fat', 'Fat', 'g'], ['satFat', 'of which saturates', 'g'],
  ['fibre', 'Fibre', 'g'], ['salt', 'Salt', 'g'],
]

/**
 * per100: Nutrients; basis 'g'|'ml'; serving: { name, amount } | null; packageSize: number | null.
 * estimated: keys worked out from other values (kJ to kcal, sodium to salt).
 */
export default function NutritionTable({ per100, basis = 'g', serving, packageSize, estimated = [] }) {
  const u = basis === 'ml' ? 'ml' : 'g'
  const cols = [{ id: 'p100', head: nt('per 100 {0}', u), amount: 100 }]
  if (serving?.amount > 0) cols.push({ id: 'serv', head: nt('per serving ({0} {1})', serving.amount, u), amount: serving.amount })
  if (packageSize > 0) cols.push({ id: 'pack', head: nt('per pack ({0} {1})', packageSize, u), amount: packageSize })
  const est = new Set(estimated)
  const cell = (key, amount) => {
    const t = scale(per100 || {}, amount)
    const v = key === 'kj' ? kjOf(t.kcal) : t[key]
    if (v == null) return <span className="nu-missing" aria-label={nt('unknown')}>?</span>
    const worked = est.has(key) || key === 'kj'
    return <span>{fmtNut(v, key === 'kcal' || key === 'kj' ? 0 : 1)}{worked && <span className="nu-est" title={nt('worked out from another value')}>{nt('est.')}</span>}</span>
  }
  return <table className="nu-table">
    <caption className="nu-sr">{nt('Nutrition values')}</caption>
    <thead><tr><th scope="col"><span className="nu-sr">{nt('Nutrient')}</span></th>{cols.map(c => <th scope="col" key={c.id}>{c.head}</th>)}</tr></thead>
    <tbody>{ROWS.map(([k, label, unit]) => <tr key={k}>
      <th scope="row">{nt(label)} <span className="muted">{unit}</span></th>
      {cols.map(c => <td key={c.id}>{cell(k, c.amount)}</td>)}
    </tr>)}</tbody>
  </table>
}
