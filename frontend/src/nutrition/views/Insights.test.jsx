// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { button, cleanup, click, mount, rpcTable } from '../plan-test-utils.jsx'
import { addDays, todayISO } from '../plan-kit.jsx'

const mocks = vi.hoisted(() => ({ rpc: null, S: null }))
vi.mock('../api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null }))
vi.mock('../../store/useStore.js', () => ({ useStore: Object.assign(sel => (sel ? sel({ S: mocks.S }) : { S: mocks.S }), { getState: () => ({ S: mocks.S }) }) }))

const { default: Insights } = await import('./Insights.jsx')

const today = todayISO()
const rows = n => Array.from({ length: n }, (_, i) => {
  const date = addDays(today, -(n - 1 - i)), logged = i % 3 === 0
  return { date, count: logged ? 3 : 0, totals: { kcal: logged ? 2000 : 0, protein: logged ? 150 : 0, carbs: 0, fat: 0, fibre: 0 } }
})

beforeEach(() => {
  mocks.S = { unit: 'kg', workouts: [], bodyweight: [{ d: addDays(today, -6), w: 80 }, { d: today, w: 79.5 }] }
  mocks.rpc = rpcTable({
    'analytics.days': ({ from, to }) => ({ days: rows(Math.round((new Date(to) - new Date(from)) / 864e5) + 1), planned: [] }),
    'settings.get': { targets: { mode: 'same', rest: { kcal: 2200, protein: 150 } }, currency: 'GBP', meals: [] },
  })
})
afterEach(cleanup)

describe('Insights', () => {
  it('averages logged days only and says what is a gap', async () => {
    const { el } = await mount(<Insights />, { path: '/food/insights' })
    expect(el.textContent).toContain('not proof of what causes what')
    expect(el.textContent).toContain('Days you did not log are left blank')
    expect(el.textContent).toContain('10 of 30 days')
    const avg = [...el.querySelectorAll('.nu-pl-stat')].find(s => s.textContent.includes('Calories'))
    expect(avg.textContent).toContain('2,000 kcal') // not 667: the empty days are not zeros
    expect(el.querySelectorAll('.nu-pl-gap').length).toBeGreaterThan(0)
  })

  it('refetches for another range', async () => {
    const { el } = await mount(<Insights />, { path: '/food/insights' })
    await click(button(el, '7 days'))
    const last = mocks.rpc.called('analytics.days').at(-1)
    expect(new Date(last.to) - new Date(last.from)).toBe(6 * 864e5)
  })

  it('says so when nothing is logged', async () => {
    mocks.rpc = rpcTable({ 'analytics.days': { days: rows(30).map(r => ({ ...r, count: 0 })), planned: [] }, 'settings.get': { targets: {}, meals: [] } })
    const { el } = await mount(<Insights />, { path: '/food/insights' })
    expect(el.textContent).toContain('Nothing logged in these 30 days')
  })

  it('shows the server message when the days cannot load', async () => {
    mocks.rpc = rpcTable({ 'analytics.days': () => { throw new Error('Range too long') }, 'settings.get': { targets: {}, meals: [] } })
    const { el } = await mount(<Insights />, { path: '/food/insights' })
    expect(el.querySelector('[role="alert"]').textContent).toContain('Range too long')
  })
})
