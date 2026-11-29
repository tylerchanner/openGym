// A bar per day with the day's target as a tick. A day with nothing logged has no bar, only a
// small dot on the baseline: a gap, not a zero. A table with the same numbers sits under the chart.
import { fmtDate } from '../../lib/format.js'
import { nt } from '../i18n.js'
import { fmt } from '../plan-kit.jsx'

export default function InsightsBars({ rows, field, targetField, unit, label }) {
  const vals = rows.map(r => r[field]).filter(v => v != null)
  const max = Math.max(1, ...vals, ...rows.map(r => r[targetField]).filter(v => v != null)) * 1.08
  const n = rows.length, W = 100 / n
  const y = v => 100 - (v / max) * 100
  const loggedDays = vals.length
  const avg = loggedDays ? Math.round(vals.reduce((a, b) => a + b, 0) / loggedDays) : null
  return <figure className="nu-pl-chart">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" height="140" width="100%"
      aria-label={nt('{0}: {1} of {2} days logged{3}', label, loggedDays, n, avg != null ? nt(', average {0} {1}', fmt(avg), unit) : '')}>
      {rows.map((r, i) => {
        const v = r[field], t = r[targetField]
        return <g key={r.date}>
          {v == null
            ? <circle cx={i * W + W / 2} cy={97} r={0.9} className="nu-pl-gap" vectorEffect="non-scaling-stroke" />
            : <rect x={i * W + W * 0.12} width={W * 0.76} y={y(v)} height={100 - y(v)} className={'nu-pl-bar-rect' + (r.training ? ' training' : '')} />}
          {t != null && <line x1={i * W + W * 0.04} x2={i * W + W * 0.96} y1={y(t)} y2={y(t)} className="nu-pl-target" vectorEffect="non-scaling-stroke" />}
        </g>
      })}
    </svg>
    <figcaption className="muted small">
      {nt('Top of the chart: {0} {1}. Line: your target. Dot: not logged. Darker bars: training days.', fmt(max), unit)}
    </figcaption>
    <details className="nu-pl-details">
      <summary>{nt('Show as a table')}</summary>
      <table className="nu-pl-table">
        <thead><tr><th scope="col">{nt('Day')}</th><th scope="col">{label}</th><th scope="col">{nt('Target')}</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.date}>
          <th scope="row">{fmtDate(r.date, true)}</th>
          <td>{r[field] == null ? nt('not logged') : fmt(r[field])}</td>
          <td>{r[targetField] == null ? '–' : fmt(r[targetField])}</td>
        </tr>)}</tbody>
      </table>
    </details>
  </figure>
}
