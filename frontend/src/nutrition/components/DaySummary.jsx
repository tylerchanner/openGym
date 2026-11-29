// Eaten and left against the day's targets. Every number comes from diary.day (the server's own
// totals, targets and remaining); this only lays them out. A screen reader gets one sentence that
// updates when the numbers do.
import { LABELS } from '../../../../api/nutrition/core/nutrients.js'
import { nt } from '../i18n.js'
import { fmtNut } from './Macros.jsx'

function Meter({ label, unit, eaten, target, left, strong, incomplete }) {
  const known = target != null && target > 0
  const over = known && eaten != null && eaten > target
  return <div className={'nu-meter' + (strong ? ' strong' : '') + (over ? ' over' : '')}>
    <div className="nu-meter-head">
      <span className="nu-meter-label">{label}</span>
      <span className="nu-meter-val"><b>{fmtNut(eaten ?? 0)}</b>{incomplete ? '+' : ''}{known ? <span className="muted"> / {fmtNut(target)} {unit}</span> : <span className="muted"> {unit}</span>}</span>
    </div>
    {known && <progress className="nu-bar" max={target} value={Math.min(eaten ?? 0, target)} aria-label={nt('{0} against target', label)} />}
    {known && <div className="nu-meter-left small muted">{over || left === 0 ? (over ? nt('Over target') : nt('Target reached')) : nt('{0} {1} left', fmtNut(left), unit)}</div>}
  </div>
}

export default function DaySummary({ day, busy }) {
  const t = day.totals || {}, tg = day.targets || {}, rem = day.remaining || {}
  const inc = new Set(t.incomplete || [])
  const spoken = [
    tg.kcal != null ? nt('{0} of {1} kcal eaten, {2} left.', fmtNut(t.kcal ?? 0), fmtNut(tg.kcal), fmtNut(rem.kcal)) : nt('{0} kcal eaten.', fmtNut(t.kcal ?? 0)),
    tg.protein != null ? nt('Protein {0} of {1} g, {2} left.', fmtNut(t.protein ?? 0), fmtNut(tg.protein), fmtNut(rem.protein)) : nt('Protein {0} g.', fmtNut(t.protein ?? 0)),
  ].join(' ')
  return <section className={'card nu-summary' + (busy ? ' nu-busy' : '')} aria-label={nt('Totals for the day')}>
    <p className="nu-sr" role="status" aria-live="polite">{spoken}</p>
    <Meter label={nt('Calories')} unit="kcal" eaten={t.kcal} target={tg.kcal} left={rem.kcal} incomplete={inc.has('kcal')} strong />
    <Meter label={nt('Protein')} unit="g" eaten={t.protein} target={tg.protein} left={rem.protein} incomplete={inc.has('protein')} strong />
    <div className="nu-meters-small">
      <Meter label={nt('Carbs')} unit="g" eaten={t.carbs} target={tg.carbs} left={rem.carbs} incomplete={inc.has('carbs')} />
      <Meter label={nt('Fat')} unit="g" eaten={t.fat} target={tg.fat} left={rem.fat} incomplete={inc.has('fat')} />
      <Meter label={nt('Fibre')} unit="g" eaten={t.fibre} target={tg.fibre} left={rem.fibre} incomplete={inc.has('fibre')} />
    </div>
    {inc.size > 0 && <p className="small muted nu-inc">{nt('A "+" means some items do not know their {0}, so the real total is at least this.', [...inc].filter(k => k !== 'micros').map(k => (LABELS[k] || k).toLowerCase()).join(', '))}</p>}
    {tg.kcal == null && tg.protein == null && <p className="small muted nu-inc">{nt('No targets set yet. Add them under Food settings.')}</p>}
  </section>
}
