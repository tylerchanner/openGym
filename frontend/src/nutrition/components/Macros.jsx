// A compact "420 kcal · P 32 · C 41 · F 12" line. A nutrient nobody knows shows as a dash, and
// a total some items did not know is marked with a "+" (at least this much).
import { nt } from '../i18n.js'

const fmt = (v, d = 0) => (v == null ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString())
const plus = (t, k) => (t?.incomplete?.includes(k) ? '+' : '')

export { fmt as fmtNut }
export function kcalText(t) { return t?.kcal == null ? nt('? kcal') : nt('{0}{1} kcal', fmt(t.kcal), plus(t, 'kcal')) }

/** "P 32 · C 41 · F 12" without the calories, for a row that shows them apart. */
export function MacroLine({ totals, className = '' }) {
  const t = totals || {}
  return <span className={'nu-macros ' + className}>
    <span aria-label={nt('protein')}>P {fmt(t.protein)}{plus(t, 'protein')}</span>
    <span aria-label={nt('carbohydrate')}> · C {fmt(t.carbs)}{plus(t, 'carbs')}</span>
    <span aria-label={nt('fat')}> · F {fmt(t.fat)}{plus(t, 'fat')}</span>
  </span>
}

export default function Macros({ totals, className = '' }) {
  const t = totals || {}
  return <span className={'nu-macros ' + className}>
    <b>{kcalText(t)}</b>
    <span aria-label={nt('protein')}> · P {fmt(t.protein)}{plus(t, 'protein')}</span>
    <span aria-label={nt('carbohydrate')}> · C {fmt(t.carbs)}{plus(t, 'carbs')}</span>
    <span aria-label={nt('fat')}> · F {fmt(t.fat)}{plus(t, 'fat')}</span>
  </span>
}
