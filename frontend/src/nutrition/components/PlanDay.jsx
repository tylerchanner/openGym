// One day of the meal plan: what is planned, per meal, and what the day adds up to against the
// targets. A planned row is an intention: "Log" is the only thing here that touches the diary.
import Icon from '../../components/Icon.jsx'
import { fmtDate } from '../../lib/format.js'
import { nt } from '../i18n.js'
import { fmt, qtyText } from '../plan-kit.jsx'
import Macros from './Macros.jsx'

export function describeEntry(e) {
  const q = e.quantity
  const name = e.name || (e.leftover ? e.note : '') || (e.recipeId ? nt('A recipe') : e.preparedId ? nt('A cooked batch') : nt('A food'))
  let amount = ''
  if (e.leftover && !e.recipeId) amount = nt('Leftovers')
  else if (e.recipeId) amount = q == null ? '' : q === 1 ? nt('1 serving') : nt('{0} servings', fmt(q, 2))
  else if (e.preparedId) amount = q == null ? '' : q === 1 ? nt('1 portion') : nt('{0} portions', fmt(q, 2))
  else amount = qtyText(q, e.unit)
  return { name, amount }
}

/** "1,840 of 2,200 kcal" and "142 of 150 g protein" for the planned day, with a bar. */
export function PlanTotals({ totals, targets }) {
  const row = (key, label, unit) => {
    const v = totals?.[key], t = targets?.[key]
    if (v == null && !t) return null
    const pct = t && v != null ? Math.min(100, (v / t) * 100) : 0
    return <div className="nu-pl-total">
      <span>{label}: <b>{fmt(v ?? 0)}</b>{t ? <span className="muted"> {nt('of {0}', fmt(t))}</span> : null} {unit}</span>
      {t ? <span className="nu-pl-bar" role="img" aria-label={nt('{0} percent of the {1} target', Math.round(pct), label)}><i style={{ width: pct + '%' }} /></span> : null}
    </div>
  }
  return <div className="nu-pl-totals">
    {row('kcal', nt('Planned'), 'kcal')}
    {row('protein', nt('Protein'), 'g')}
  </div>
}

export default function PlanDay({ date, entries, totals, targets, meals, today, training, onAdd, onMenu, onLog }) {
  const known = new Set(meals.map(m => m.id))
  const groups = [...meals.map(m => [m.id, m.name]), ...[...new Set(entries.filter(e => !known.has(e.meal)).map(e => e.meal))].map(m => [m, m])]
  return <section className={'nu-pl-day' + (date === today ? ' today' : '')} aria-label={fmtDate(date, true)}>
    <div className="nu-pl-day-h">
      <h2>{fmtDate(date, true)}</h2>
      {date === today && <span className="nu-pl-badge ok">{nt('Today')}</span>}
      {training && <span className="nu-pl-badge">{nt('Training day')}</span>}
    </div>
    {groups.map(([id, name]) => {
      const rows = entries.filter(e => e.meal === id).sort((a, b) => (a.position || 0) - (b.position || 0))
      return <div key={id} className="nu-pl-meal">
        <div className="nu-pl-meal-h"><h3>{name}</h3>
          <button className="iconbtn" aria-label={nt('Add to {0} on {1}', name, fmtDate(date, true))} onClick={() => onAdd(date, id)}><Icon name="plus" /></button></div>
        {rows.map(e => {
          const d = describeEntry(e)
          const logged = !!e.loggedGroup
          return <div key={e.id} className={'nu-pl-entry' + (logged ? ' logged' : '')}>
            <div className="nu-pl-row-main">
              <span className="nu-pl-title">{d.name}</span>
              <span className="muted small">{d.amount}{e.totals ? <> · <Macros totals={e.totals} /></> : null}</span>
            </div>
            {logged ? <span className="nu-pl-badge ok">{nt('Logged')}</span>
              : <button className="btn sm" onClick={() => onLog(e)} aria-label={nt('Log {0}', d.name)}>{nt('Log')}</button>}
            <button className="iconbtn" aria-label={nt('More for {0}', d.name)} onClick={() => onMenu(e)}><Icon name="more" /></button>
          </div>
        })}
      </div>
    })}
    <PlanTotals totals={totals} targets={targets} />
  </section>
}
