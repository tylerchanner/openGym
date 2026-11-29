// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { button, buttons, cleanup, click, mount, openSheetEl, rpcTable } from '../plan-test-utils.jsx'
import { mondayOf, todayISO } from '../plan-kit.jsx'

const mocks = vi.hoisted(() => ({ rpc: null, S: { workouts: [], bodyweight: [], unit: 'kg' } }))
vi.mock('../api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null }))
vi.mock('../../store/useStore.js', () => ({ useStore: Object.assign(sel => (sel ? sel({ S: mocks.S }) : { S: mocks.S }), { getState: () => ({ S: mocks.S }) }) }))
vi.mock('../../components/DateField.jsx', () => ({ default: () => <span /> }))
vi.mock('../components/FoodPicker.jsx', () => ({ pickFood: vi.fn(async () => null) }))

const { default: MealPlan } = await import('./MealPlan.jsx')

const monday = mondayOf(todayISO())
const entry = { id: 'e1', date: monday, meal: 'dinner', recipeId: 'r1', quantity: 1, unit: 'serving', name: 'Chicken pasta', loggedGroup: null, totals: { kcal: 520, protein: 41, carbs: 55, fat: 12 } }
let logged = false
const table = () => ({
  'plan.range': () => ({
    entries: [{ ...entry, loggedGroup: logged ? 'g1' : null }],
    days: [{ date: monday, totals: { kcal: 1840, protein: 142, carbs: 200, fat: 60 } }],
  }),
  'settings.get': { meals: [{ id: 'dinner', name: 'Dinner', on: true }, { id: 'lunch', name: 'Lunch', on: true }], targets: { mode: 'same', rest: { kcal: 2200, protein: 150 } }, currency: 'GBP' },
  'ai.status': { available: true },
  'plan.log': () => { logged = true; return { groupId: 'g1', entries: [] } },
  'shopping.generate': { list: { id: 'l9', name: 'Shopping' }, covered: [{ name: 'Rice', have: 500, need: 300, unit: 'g' }], problems: [] },
  'plan.copy': [],
})

beforeEach(() => { logged = false; mocks.rpc = rpcTable(table()) })
afterEach(cleanup)

describe('MealPlan', () => {
  it('shows the week, the projected totals against the targets, and that planning is not logging', async () => {
    const { el } = await mount(<MealPlan />, { path: '/food/plan' })
    expect(el.querySelectorAll('.nu-pl-day')).toHaveLength(7)
    expect(el.textContent).toContain('Planning does not log food')
    expect(el.textContent).toContain('Chicken pasta')
    const day = el.querySelector('.nu-pl-day')
    expect(day.textContent).toContain('1,840')
    expect(day.textContent).toContain('of 2,200')
    expect(day.textContent).toContain('142')
    expect(day.textContent).toContain('of 150')
    expect(mocks.rpc.called('plan.range')[0]).toEqual({ from: monday, to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })

  it('"Log" calls plan.log and the row then shows as logged', async () => {
    const { el } = await mount(<MealPlan />, { path: '/food/plan' })
    await click(button(el, 'Log Chicken pasta'))
    expect(mocks.rpc.called('plan.log')).toEqual([{ id: 'e1' }])
    expect(mocks.rpc.called('diary.add')).toHaveLength(0)
    expect(el.querySelector('.nu-pl-entry.logged').textContent).toContain('Logged')
    expect(buttons(el, 'Log Chicken pasta')).toHaveLength(0)
  })

  it('offers the AI only when it is available', async () => {
    const { el } = await mount(<MealPlan />, { path: '/food/plan' })
    expect(buttons(el, 'Generate with AI')).toHaveLength(1)
    await cleanup()
    mocks.rpc = rpcTable({ ...table(), 'ai.status': { available: false } })
    const again = await mount(<MealPlan />, { path: '/food/plan' })
    expect(buttons(again.el, 'Generate with AI')).toHaveLength(0)
  })

  it('makes the shopping list for the shown week and opens it', async () => {
    const { el, box } = await mount(<MealPlan />, { path: '/food/plan' })
    await click(button(el, 'Shopping list for this week'))
    expect(mocks.rpc.called('shopping.generate')[0]).toMatchObject({ from: monday })
    expect(box.location.pathname).toBe('/food/shopping/l9')
    expect(box.location.state.covered).toHaveLength(1)
  })

  it('moves an entry to another day and meal', async () => {
    mocks.rpc = rpcTable({ ...table(), 'plan.move': { ...entry, meal: 'lunch' } })
    const { el } = await mount(<MealPlan />, { path: '/food/plan' })
    await click(button(el, 'More for Chicken pasta'))
    await click(button(await openSheetEl(), 'Move to another day'))
    const sheet = await openSheetEl()
    await click(button(sheet, 'Lunch'))
    await click(button(sheet, 'Move'))
    expect(mocks.rpc.called('plan.move')[0]).toEqual({ id: 'e1', date: monday, meal: 'lunch' })
  })

  it('shows the server message when the plan cannot load', async () => {
    mocks.rpc = rpcTable({ ...table(), 'plan.range': () => { throw new Error('Plan unavailable') } })
    const { el } = await mount(<MealPlan />, { path: '/food/plan' })
    expect(el.querySelector('[role="alert"]').textContent).toContain('Plan unavailable')
  })
})
