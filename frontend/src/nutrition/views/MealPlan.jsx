// The week ahead. Planning is not logging: a planned meal only reminds you, feeds the shopping
// list and shows the day's projected totals. "Log" on an entry is what writes it to the diary.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { useStore } from '../../store/useStore.js'
import { fmtDateRange } from '../../lib/format.js'
import { targetsFor } from '../../../../api/nutrition/core/analytics.js'
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import { openPlanAdd, entryPayload } from '../components/PlanAdd.jsx'
import { openPlanAi } from '../components/PlanAi.jsx'
import PlanDay, { describeEntry } from '../components/PlanDay.jsx'
import { openMenu, planConfirm } from '../components/PlanSheets.jsx'
import { askWhen } from '../components/PlanWhen.jsx'
import { offerStock } from '../components/logging.jsx'
import { dayTypeOf } from '../day-type.js'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { ErrorLine, Loading, addDays, attempt, dateRange, defaultMeal, errText, mealName, mondayOf, notify, todayISO, useRpcData, useSettings } from '../plan-kit.jsx'

export default function MealPlan() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const [start, setStart] = useState(() => mondayOf(todayISO()))
  const end = addDays(start, 6)
  const today = todayISO()
  const plan = useRpcData('plan.range', { from: start, to: end })
  const { settings, meals, error: settingsError } = useSettings()
  const ai = useRpcData('ai.status', {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const entries = plan.data?.entries || []
  const totalsOf = useMemo(() => Object.fromEntries((plan.data?.days || []).map(d => [d.date, d.totals])), [plan.data])
  const days = dateRange(start, end)

  const run = async (fn, msg) => {
    setBusy(true); setError(null)
    try { const r = await fn(); if (msg) notify(msg); return r } catch (e) { setError(errText(e)); return undefined } finally { setBusy(false) }
  }
  const log = async e => {
    const r = await run(() => rpc('plan.log', { id: e.id }), nt('Logged {0}.', describeEntry(e).name))
    if (r !== undefined) { offerStock(r); plan.reload() }
  }
  const move = async e => {
    const to = await askWhen({ title: nt('Move to'), date: e.date, meal: e.meal, confirm: nt('Move') })
    if (to && (to.date !== e.date || to.meal !== e.meal) && await run(() => rpc('plan.move', { id: e.id, ...to })) !== undefined) plan.reload()
  }
  const remove = async e => {
    if (await run(() => rpc('plan.delete', { id: e.id })) === undefined) return
    plan.reload()
    notify(nt('Removed from the plan.'), { action: nt('Undo'), onAction: async () => { await attempt(() => rpc('plan.save', { entry: entryPayload(e) })); plan.reload() } })
  }
  const menu = e => openMenu({
    title: describeEntry(e).name,
    items: [
      !e.loggedGroup && { label: nt('Log this now'), sub: nt('Writes it to your diary'), onClick: () => log(e) },
      { label: nt('Move to another day or meal'), onClick: () => move(e) },
      { label: nt('Remove from the plan'), sub: nt('Does not touch your diary'), danger: true, onClick: () => remove(e) },
    ],
  })
  const copyLast = async () => {
    if (entries.length && !await planConfirm({ title: nt('Copy last week?'), message: nt('Last week\'s meals are added to this week, next to what is already planned.'), confirmText: nt('Copy') })) return
    if (await run(() => rpc('plan.copy', { from: addDays(start, -7), to: addDays(start, -1), toStart: start }), nt('Last week copied.')) !== undefined) plan.reload()
  }
  const shop = async () => {
    const r = await run(() => rpc('shopping.generate', { from: start, to: end, name: nt('Shopping for {0}', fmtDateRange(start, end, false)) }))
    if (r?.list) nav('/food/shopping/' + r.list.id, { state: { covered: r.covered || [], problems: r.problems || [] } })
  }
  const add = (date, meal) => openPlanAdd({ date, meal: meal || defaultMeal(meals), meals, onSaved: plan.reload })

  return <div className="narrow nu-pl-page nu-pl-wide">
    <FoodHeader title={nt('Plan')} sub={fmtDateRange(start, end, true)} />
    <SectionNav />
    <p className="nu-pl-note" role="note"><Icon name="info" /> {nt('Planning does not log food. Tap Log on a meal when you eat it.')}</p>
    <div className="nu-pl-weeknav">
      <button className="iconbtn" aria-label={nt('Previous week')} onClick={() => setStart(addDays(start, -7))}><Icon name="chevronLeft" /></button>
      <button className="btn sm" disabled={start === mondayOf(today)} onClick={() => setStart(mondayOf(today))}>{nt('This week')}</button>
      <button className="iconbtn" aria-label={nt('Next week')} onClick={() => setStart(addDays(start, 7))}><Icon name="chevronRight" /></button>
    </div>
    <div className="nu-pl-actions wrap">
      <button className="btn sm" disabled={busy} onClick={copyLast}>{nt('Copy last week')}</button>
      {ai.data?.available && <button className="btn sm" disabled={busy} onClick={() => openPlanAi({ from: start, to: end, mealName: id => mealName(meals, id), onSaved: plan.reload })}><Icon name="sparkles" /> {nt('Generate with AI')}</button>}
      <button className="btn sm primary" disabled={busy} onClick={shop}><Icon name="basket" /> {nt('Shopping list for this week')}</button>
    </div>
    <ErrorLine error={error || plan.error || settingsError} onRetry={plan.error ? plan.reload : undefined} />
    {plan.loading && !plan.data && <Loading what={nt('Loading the week...')} />}
    {plan.data && <div className="nu-pl-week" aria-busy={plan.loading}>
      {days.map(date => <PlanDay key={date} date={date} today={today} meals={meals}
        entries={entries.filter(e => e.date === date)} totals={totalsOf[date]}
        training={dayTypeOf(S, date) === 'training'}
        targets={settings ? targetsFor(settings.targets, dayTypeOf(S, date)) : {}}
        onAdd={add} onMenu={menu} onLog={log} />)}
    </div>}
  </div>
}
