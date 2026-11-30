// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { buildInsights, splitAnalytics, weighIns } from './plan-insights.js'

const S = {
  unit: 'lb',
  workouts: [{ d: '2026-11-24' }, { d: '2026-11-26' }],
  bodyweight: [{ d: '2026-11-23', w: 180 }, { d: '2026-11-23', w: 182 }, { d: '2026-11-29', w: 178 }, { d: '2026-10-01', w: 190 }],
}
const day = (date, kcal, protein, count = 1) => ({ date, count, totals: { kcal, protein, carbs: 100, fat: 50, fibre: 20 } })
const settings = { targets: { mode: 'same', rest: { kcal: 2200, protein: 150 } } }

describe('buildInsights', () => {
  const days = [day('2026-11-23', 2000, 140), day('2026-11-24', 0, 0, 0), day('2026-11-25', 0, 0, 0), day('2026-11-26', 2400, 160), day('2026-11-27', 0, 0, 0), day('2026-11-28', 2200, 150), day('2026-11-29', 0, 0, 0)]
  const d = buildInsights({ days, settings, S, from: '2026-11-23', to: '2026-11-29', planned: [{ date: '2026-11-23', totals: { kcal: 2100, protein: 150 } }] })

  it('treats days with nothing logged as gaps, not as zero', () => {
    expect(d.summary.loggedDays).toBe(3)
    expect(d.summary.average.kcal).toBe(2200) // (2000 + 2400 + 2200) / 3, not / 7
    expect(d.rows.map(r => r.kcal)).toEqual([2000, null, null, 2400, null, 2200, null])
    expect(d.rows.filter(r => !r.logged)).toHaveLength(4)
  })
  it('counts the protein target hits on logged days only', () => {
    expect(d.summary.protein).toMatchObject({ daysWithTarget: 3, hit: 3 })
  })
  it('pairs training sessions with the week, and the plan with what was eaten', () => {
    expect(d.weeks).toEqual([{ week: '2026-11-23', sessions: 2, days: 3, kcal: 2200, protein: 150 }])
    expect(d.vsPlan).toMatchObject({ days: 1, planned: 2100, actual: 2000 })
  })
  it('keeps weigh-ins in the profile unit, one per day, inside the range', () => {
    expect(d.unit).toBe('lb')
    expect(d.weights).toEqual([{ date: '2026-11-23', w: 181 }, { date: '2026-11-29', w: 178 }])
    expect(d.sentences.join(' ')).not.toContain(' kg ')
  })
  it('asks for more logging before it claims a pattern', () => {
    const few = buildInsights({ days: [day('2026-11-23', 2000, 140), day('2026-11-24', 0, 0, 0)], settings, S, from: '2026-11-23', to: '2026-11-24' })
    expect(few.sentences).toEqual(['Log a few more days to see patterns (1 so far).'])
  })
})

describe('helpers', () => {
  it('weighIns skips junk', () => expect(weighIns({ bodyweight: [{ d: '2026-11-23', w: 0 }, { w: 80 }, null] }, '2026-11-01', '2026-11-30')).toEqual([]))
  it('splitAnalytics reads analytics.days: { days, planned }', () => {
    const rows = [{ date: 'a', count: 1 }]
    expect(splitAnalytics({ days: rows, planned: [{ date: 'a' }] })).toEqual({ days: rows, planned: [{ date: 'a' }] })
    expect(splitAnalytics({ days: rows })).toEqual({ days: rows, planned: [] })
  })
})
