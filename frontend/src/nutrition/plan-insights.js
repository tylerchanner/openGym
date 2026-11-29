// The Insights screen's numbers. The arithmetic is api/nutrition/core/analytics.js; this joins
// the diary with openGym's own data (weigh-ins, workouts) and keeps one rule: a day without a
// diary entry is a gap, never a day of zero calories, in every average and chart.
import { insights, summarize, targetsFor, workoutDates } from '../../../api/nutrition/core/analytics.js'
import { dayTypeOf } from './day-type.js'
import { addDays, dateRange, mondayOf } from './plan-kit.jsx'
import { nt } from './i18n.js'

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const r0 = v => (v == null ? null : Math.round(v))

/** Weigh-ins in the profile's own unit (S.unit), one per day (the mean of that day's), inside the range. */
export function weighIns(S, from, to) {
  const byDay = new Map()
  for (const b of Array.isArray(S?.bodyweight) ? S.bodyweight : []) {
    const d = typeof b?.d === 'string' ? b.d.slice(0, 10) : null
    if (!d || d < from || d > to || !(Number(b.w) > 0)) continue
    if (!byDay.has(d)) byDay.set(d, [])
    byDay.get(d).push(Number(b.w))
  }
  return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, ws]) => ({ date, w: Math.round(mean(ws) * 100) / 100 }))
}

/**
 * days: analytics.days rows [{ date, count, totals }], planned: [{ date, totals }].
 * Returns everything the screen draws.
 */
export function buildInsights({ days, planned = [], settings, S, from, to }) {
  const targets = settings?.targets || {}
  const unit = S?.unit === 'lb' ? 'lb' : 'kg'
  const dayType = d => dayTypeOf(S, d)
  const weights = weighIns(S, from, to)
  // The core names the field kg but only does arithmetic: values in the profile's unit stay in it.
  const summary = summarize(days, { targets, dayType, weights: weights.map(x => ({ date: x.date, kg: x.w })) })
  const sentences = insights(summary).map(s => s.replace(/ kg a week/g, ` ${unit} a week`))

  const byDate = new Map(days.map(d => [d.date, d]))
  const logged = d => !!d && d.count > 0 && d.totals?.kcal != null
  const rows = dateRange(from, to).map(date => {
    const d = byDate.get(date)
    const t = targetsFor(targets, dayType(date))
    return {
      date, logged: logged(d), training: dayType(date) === 'training',
      kcal: logged(d) ? d.totals.kcal : null, protein: logged(d) ? d.totals.protein ?? null : null,
      kcalTarget: t.kcal ?? null, proteinTarget: t.protein ?? null,
    }
  })

  const plannedBy = new Map(planned.map(p => [p.date, p.totals]))
  const both = rows.filter(r => r.logged && plannedBy.get(r.date)?.kcal > 0)
  const vsPlan = both.length ? {
    days: both.length,
    planned: r0(mean(both.map(r => plannedBy.get(r.date).kcal))),
    actual: r0(mean(both.map(r => r.kcal))),
    plannedProtein: r0(mean(both.map(r => plannedBy.get(r.date).protein).filter(v => v != null))),
    actualProtein: r0(mean(both.filter(r => r.protein != null).map(r => r.protein))),
  } : null

  // Weeks, Monday first, with the training sessions of that week beside the week's nutrition.
  const sessions = workoutDates(S?.workouts)
  const weekStats = new Map(summary.weekly.map(w => [w.week, w]))
  const weeks = [...new Set(rows.map(r => mondayOf(r.date)))].map(week => {
    const inWeek = dateRange(week, addDays(week, 6)).filter(d => d >= from && d <= to)
    const w = weekStats.get(week)
    return { week, sessions: inWeek.filter(d => sessions.has(d)).length, days: w?.days ?? 0, kcal: w?.kcal ?? null, protein: w?.protein ?? null }
  })
  return { unit, summary, sentences, rows, weights, vsPlan, weeks, targetsSet: !!(targets.rest?.kcal || targets.training?.kcal) }
}

export const rangeNote = () => nt('These are patterns in your own log, not proof of what causes what. Days you did not log are left blank and are not counted in any average.')

/**
 * analytics.days is "diary.range plus planned": an object with the days and the planned totals.
 * Read leniently, since an array of days (optionally with `planned` rows or a per-day `planned`) is
 * the other natural shape.
 */
export function splitAnalytics(data) {
  if (Array.isArray(data)) {
    const planned = Array.isArray(data.planned) ? data.planned : data.filter(r => r.planned).map(r => ({ date: r.date, totals: r.planned.totals || r.planned }))
    return { days: data, planned }
  }
  return { days: data?.days || data?.diary || data?.range || [], planned: data?.planned || [] }
}
