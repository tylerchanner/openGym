// What your eating looked like over 7, 30 or 90 days, next to your weigh-ins and your training.
// These are patterns in a log, never causes: the page says so, and a day you did not log is a gap.
import { useMemo, useState } from 'react'
import LineChart from '../../components/LineChart.jsx'
import { useStore } from '../../store/useStore.js'
import { fmtDate } from '../../lib/format.js'
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import InsightsBars from '../components/InsightsBars.jsx'
import { nt } from '../i18n.js'
import { buildInsights, rangeNote, splitAnalytics } from '../plan-insights.js'
import { Block, Empty, ErrorLine, Loading, addDays, fmt, todayISO, useRpcData } from '../plan-kit.jsx'

const RANGES = [7, 30, 90]

function Stat({ label, value, unit }) {
  return <div className="nu-pl-stat"><span className="muted small">{label}</span><b>{value == null ? '–' : fmt(value)}{value != null && unit ? ' ' + unit : ''}</b></div>
}

export default function Insights() {
  const S = useStore(s => s.S)
  const [n, setN] = useState(30)
  const to = todayISO()
  const from = addDays(to, -(n - 1))
  const days = useRpcData('analytics.days', { from, to })
  const settings = useRpcData('settings.get', {})
  const d = useMemo(() => (days.data && settings.data
    ? buildInsights({ ...splitAnalytics(days.data), settings: settings.data, S, from, to })
    : null), [days.data, settings.data, S, from, to])
  const s = d?.summary
  const error = days.error || settings.error
  const reload = () => { days.reload(); settings.reload() }
  return <div className="narrow nu-pl-page">
    <FoodHeader title={nt('Insights')} />
    <SectionNav />
    <div className="chips wrap" role="group" aria-label={nt('Period')}>
      {RANGES.map(r => <button key={r} className={'chip' + (n === r ? ' on' : '')} aria-pressed={n === r} onClick={() => setN(r)}>{nt('{0} days', r)}</button>)}
    </div>
    <p className="nu-pl-note" role="note">{rangeNote()}</p>
    <ErrorLine error={error} onRetry={reload} />
    {(days.loading || settings.loading) && !d && <Loading what={nt('Crunching your log...')} />}
    {d && s.loggedDays === 0 && <Empty>{nt('Nothing logged in these {0} days yet. Log meals in Today and the charts fill in.', n)}</Empty>}
    {d && s.loggedDays > 0 && <>
      <Block title={nt('On the days you logged')} aside={<span className="muted small">{nt('{0} of {1} days', s.loggedDays, s.totalDays)}</span>}>
        <div className="nu-pl-stats">
          <Stat label={nt('Calories')} value={s.average.kcal} unit="kcal" />
          <Stat label={nt('Protein')} value={s.average.protein} unit="g" />
          <Stat label={nt('Carbs')} value={s.average.carbs} unit="g" />
          <Stat label={nt('Fat')} value={s.average.fat} unit="g" />
          <Stat label={nt('Fibre')} value={s.average.fibre} unit="g" />
        </div>
        {d.sentences.length > 0 && <ul className="nu-pl-sentences">{d.sentences.map(t => <li key={t}>{t}</li>)}</ul>}
      </Block>

      <Block title={nt('Calories each day')}><InsightsBars rows={d.rows} field="kcal" targetField="kcalTarget" unit="kcal" label={nt('Calories')} />
        {!d.targetsSet && <p className="muted small">{nt('Set daily targets in Food settings to see a target line.')}</p>}</Block>

      <Block title={nt('Protein each day')}>
        <InsightsBars rows={d.rows} field="protein" targetField="proteinTarget" unit="g" label={nt('Protein')} />
        {s.protein.rate != null && <p>{nt('Protein target reached on {0} of {1} logged days ({2}%).', s.protein.hit, s.protein.daysWithTarget, Math.round(s.protein.rate * 100))}
          <span className="muted small"> {nt('Within 10% of the target counts.')}</span></p>}
      </Block>

      <Block title={nt('Training days and rest days')}>
        <div className="nu-pl-cols">
          <div className="nu-pl-stat"><span className="muted small">{nt('Training days ({0} logged)', s.training.days)}</span>
            <b>{s.training.kcal != null ? fmt(s.training.kcal) + ' kcal' : '–'}</b><span>{s.training.protein != null ? fmt(s.training.protein) + ' g protein' : ''}</span></div>
          <div className="nu-pl-stat"><span className="muted small">{nt('Rest days ({0} logged)', s.rest.days)}</span>
            <b>{s.rest.kcal != null ? fmt(s.rest.kcal) + ' kcal' : '–'}</b><span>{s.rest.protein != null ? fmt(s.rest.protein) + ' g protein' : ''}</span></div>
        </div>
      </Block>

      {d.vsPlan && <Block title={nt('Planned and eaten')}>
        <p>{nt('On the {0} days you had a plan and logged, you planned {1} kcal and logged {2} kcal on average.', d.vsPlan.days, fmt(d.vsPlan.planned), fmt(d.vsPlan.actual))}
          {d.vsPlan.plannedProtein != null && d.vsPlan.actualProtein != null && ' ' + nt('Protein: planned {0} g, logged {1} g.', fmt(d.vsPlan.plannedProtein), fmt(d.vsPlan.actualProtein))}</p>
      </Block>}

      <Block title={nt('Weight')}>
        {d.weights.length < 2
          ? <p className="muted">{nt('Log at least two weigh-ins in this period to see a trend.')}</p>
          : <>
            <div className="chart"><LineChart h={150} unit={d.unit} points={d.weights.map(x => ({ t: new Date(x.date + 'T12:00:00').getTime(), y: x.w, d: x.date }))} /></div>
            {s.weight?.perWeek != null && <p>{nt('Trend: {0} {1} a week, from {2} to {3}.', (s.weight.perWeek > 0 ? '+' : '') + s.weight.perWeek, d.unit, fmtDate(s.weight.first.date), fmtDate(s.weight.last.date))}</p>}
          </>}
      </Block>

      <Block title={nt('Week by week')}>
        <p className="muted small">{nt('Training sessions next to the week\'s eating. A pattern to look at, not a result.')}</p>
        <table className="nu-pl-table">
          <thead><tr><th scope="col">{nt('Week of')}</th><th scope="col">{nt('Sessions')}</th><th scope="col">{nt('Days logged')}</th><th scope="col">{nt('Avg kcal')}</th><th scope="col">{nt('Avg protein')}</th></tr></thead>
          <tbody>{d.weeks.map(w => <tr key={w.week}>
            <th scope="row">{fmtDate(w.week)}</th><td>{w.sessions}</td><td>{w.days}</td><td>{w.kcal == null ? '–' : fmt(w.kcal)}</td><td>{w.protein == null ? '–' : fmt(w.protein) + ' g'}</td>
          </tr>)}</tbody>
        </table>
      </Block>
    </>}
  </div>
}
