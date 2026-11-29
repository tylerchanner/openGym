// @vitest-environment happy-dom
// Today: what is left of the day's targets (the server's numbers), the meals, a failing server.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
import { rpc } from '../api.js'
import { useUI } from '../../store/useUI.js'
import { todayISO } from '../util.js'
import { cleanup, click, fail, flush, mount, routes, SETTINGS, SHAKE, T, text, topSheet } from '../testkit.jsx'
import Today from './Today.jsx'

const day = (date, over = {}) => ({
  date,
  entries: [
    { id: 'e1', date, meal: 'lunch', groupId: 'g1', name: 'Chicken breast', brand: '', portionLabel: '150 g', totals: T(248, 46, 0, 5), estimated: false, per100: null },
    { id: 'e2', date, meal: 'lunch', groupId: 'g1', name: 'Pasta', brand: '', portionLabel: '100 g', totals: T(350, 12, 70, 2), estimated: false, per100: null },
    { id: 'e3', date, meal: 'snacks', groupId: 'g2', name: 'Plate of something', brand: '', portionLabel: '1 plate', totals: T(400, 20, 40, 15), estimated: true, per100: null },
  ],
  totals: { ...T(998, 78, 110, 22), incomplete: ['fibre'] }, byMeal: { lunch: T(598, 58, 70, 7), snacks: T(400, 20, 40, 15) },
  targets: { kcal: 2200, protein: 150, carbs: 250, fat: 70, fibre: 30 }, remaining: { kcal: 1202, protein: 72, carbs: 140, fat: 48, fibre: 30 },
  ...over,
})
const QUICK = { favourites: [SHAKE], recent: [SHAKE], frequent: [], recipes: [], templates: [], prepared: [] }

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'diary.day': ({ date }) => day(date), 'settings.get': SETTINGS, 'ai.status': { available: false }, 'foods.quick': QUICK })
  rpc.mockClear()
})
afterEach(cleanup)

describe('Today', () => {
  it('shows what is eaten and what is left, straight from diary.day', async () => {
    const host = mount(<Today />)
    await flush()
    const dayCall = rpc.mock.calls.find(c => c[0] === 'diary.day')[1]
    expect(dayCall.date).toBe(todayISO())
    expect(['training', 'rest']).toContain(dayCall.dayType)
    const t = text(host)
    expect(t).toContain((1202).toLocaleString() + ' kcal left')
    expect(t).toContain('72 g left')   // protein
    expect(host.querySelector('[role=status]').textContent).toContain('998 of ' + (2200).toLocaleString() + ' kcal eaten')
    expect(t).toMatch(/at least this/)   // fibre is unknown for some entry
  })

  it('lists the meals that are on, and any meal that has entries, not breakfast when it is off', async () => {
    const host = mount(<Today />)
    await flush()
    const heads = [...host.querySelectorAll('.nu-meal h2')].map(h => h.textContent)
    expect(heads).toEqual(['Lunch', 'Dinner', 'Snacks', 'Drinks', 'Supplements'])
    expect(text(host)).toContain('Chicken breast')
    expect(text(host)).toContain('Estimate')   // the photo-style entry is visibly marked
  })

  it('has the quick add and the tools; the AI button only when the AI is available', async () => {
    const host = mount(<Today />)
    await flush()
    expect(text(host)).toContain('Quick add')
    expect(text(host)).toContain('Scan barcode')
    expect(text(host)).toContain('What should I eat?')
    expect(text(host)).not.toContain('Describe it')
    cleanup()
    routes(rpc, { 'diary.day': ({ date }) => day(date), 'settings.get': SETTINGS, 'ai.status': { available: true }, 'foods.quick': QUICK })
    const again = mount(<Today />)
    await flush()
    expect(text(again)).toContain('Describe it')
  })

  it('Quick add from Today opens the sheet with the favourites, no navigation', async () => {
    const host = mount(<Today />)
    await flush()
    await click(host, 'Quick add')
    const sheet = topSheet()
    await flush()
    expect(text(sheet)).toContain('Protein shake')
  })

  it('the previous-day arrow asks for that day', async () => {
    const host = mount(<Today />)
    await flush()
    await click(host, 'Previous day')
    const dates = rpc.mock.calls.filter(c => c[0] === 'diary.day').map(c => c[1].date)
    expect(dates.length).toBe(2)
    expect(dates[1] < dates[0]).toBe(true)
  })

  it('a day with nothing logged says so', async () => {
    routes(rpc, { 'diary.day': ({ date }) => day(date, { entries: [], totals: T(0), byMeal: {}, remaining: { kcal: 2200, protein: 150, carbs: 250, fat: 70, fibre: 30 } }), 'settings.get': SETTINGS, 'ai.status': { available: false }, 'foods.quick': QUICK })
    const host = mount(<Today />)
    await flush()
    expect(text(host)).toContain('Nothing logged for this day yet')
  })

  it('shows the server message when the day cannot be loaded, with a retry', async () => {
    routes(rpc, { 'diary.day': () => { throw fail('The nutrition database is locked') }, 'settings.get': SETTINGS, 'ai.status': { available: false }, 'foods.quick': QUICK })
    const host = mount(<Today />)
    await flush()
    expect(host.querySelector('[role=alert]').textContent).toContain('The nutrition database is locked')
    expect(text(host)).toContain('Try again')
    expect(text(host)).toContain('Quick add')   // logging is still offered
  })
})
