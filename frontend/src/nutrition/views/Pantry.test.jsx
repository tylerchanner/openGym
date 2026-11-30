// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { button, cleanup, click, mount, openSheetEl, rpcTable } from '../plan-test-utils.jsx'
import { addDays, todayISO } from '../plan-kit.jsx'

const mocks = vi.hoisted(() => ({ rpc: null }))
vi.mock('../api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null }))
vi.mock('../../components/DateField.jsx', () => ({ default: () => <span /> }))
vi.mock('../components/FoodPicker.jsx', () => ({ pickFood: vi.fn(async () => null) }))

const { default: Pantry } = await import('./Pantry.jsx')

const today = todayISO()
const rice = { id: 'p1', foodId: 'f1', food: { id: 'f1', name: 'Rice' }, location: 'cupboard', quantity: null, unit: 'g', state: 'low', expires: null, opened: null }
const chicken = { id: 'p2', foodId: 'f2', food: { id: 'f2', name: 'Chicken' }, location: 'fridge', quantity: 500, unit: 'g', state: 'ok', expires: addDays(today, 1), opened: today }
const milk = { id: 'p3', foodId: 'f3', food: { id: 'f3', name: 'Milk' }, location: 'fridge', quantity: 1, unit: 'l', state: 'ok', expires: addDays(today, -2), opened: null }
const batch = { id: 'b1', recipeId: 'r1', name: 'Chicken pasta', portionsTotal: 4, portionsLeft: 3, perPortion: { kcal: 520, protein: 41, carbs: 55, fat: 12 }, location: 'fridge', madeOn: addDays(today, -1), expires: addDays(today, 2) }
const table = () => ({
  'pantry.list': { items: [rice, chicken, milk], prepared: [batch], alerts: { low: [rice], expiring: [chicken], expired: [milk] } },
  'settings.get': { meals: [{ id: 'dinner', name: 'Dinner', on: true }], currency: 'GBP' },
  'diary.add': { groupId: 'g', entries: [], stock: { applied: [], proposed: [] } },
})

beforeEach(() => { mocks.rpc = rpcTable(table()) })
afterEach(cleanup)

describe('Pantry', () => {
  it('shows alerts first, then rows by location', async () => {
    const { el } = await mount(<Pantry />, { path: '/food/pantry' })
    const text = el.textContent
    expect(text.indexOf('Needs attention')).toBeGreaterThan(-1)
    expect(text.indexOf('Needs attention')).toBeLessThan(text.indexOf('Cupboard'))
    expect(text).toContain('Expired')
    expect(text).toContain('Use soon')
    expect(text).toContain('Running low')
    expect(text).toContain('Fridge')
  })

  it('shows an approximate row as its state, never as a quantity', async () => {
    const { el } = await mount(<Pantry />, { path: '/food/pantry' })
    const row = [...el.querySelectorAll('.nu-pl-card')].find(c => c.textContent.includes('Rice'))
    expect(row.textContent).toContain('Running low')
    expect(row.textContent).not.toMatch(/\d+\s?(g|ml|kg|serving|package)/)
    const tracked = [...el.querySelectorAll('.nu-pl-card')].find(c => c.textContent.includes('Chicken') && c.textContent.includes('500 g'))
    expect(tracked).toBeTruthy()
  })

  it('shows dates the way the rest of the app does, never as 2026-12-20', async () => {
    const later = { ...chicken, id: 'p4', food: { id: 'f4', name: 'Pasta' }, expires: addDays(today, 10), purchased: addDays(today, -3), opened: addDays(today, -1) }
    mocks.rpc = rpcTable({ ...table(), 'pantry.list': { items: [rice, chicken, milk, later], prepared: [{ ...batch, madeOn: addDays(today, -1) }], alerts: { low: [], expiring: [], expired: [] } } })
    const { el } = await mount(<Pantry />, { path: '/food/pantry' })
    expect(el.textContent).not.toMatch(/[0-9]{4}-[0-9]{2}-[0-9]{2}/)
    for (const what of ['Use by', 'Made', 'Expired', 'Opened', 'Expires in']) expect(el.textContent, what).toContain(what)
    expect(el.textContent).toMatch(/Use by [A-Z][a-z]{2},? [0-9]{1,2} [A-Z][a-z]{2}/)
    expect(el.textContent).toMatch(/Made [A-Z][a-z]{2},? [0-9]{1,2} [A-Z][a-z]{2}/)
    expect(el.textContent).toMatch(/Expired [A-Z][a-z]{2},? [0-9]{1,2} [A-Z][a-z]{2}/)
  })

  it('highlights what expires soon and what already has', async () => {
    const { el } = await mount(<Pantry />, { path: '/food/pantry' })
    const rows = [...el.querySelectorAll('.nu-pl-card')]
    expect(rows.find(c => c.textContent.includes('Expires tomorrow')).querySelector('.nu-pl-flag.warn')).toBeTruthy()
    expect(rows.find(c => c.textContent.includes('Milk')).querySelector('.nu-pl-flag.bad')).toBeTruthy()
  })

  it('logs a portion of a cooked batch', async () => {
    const { el } = await mount(<Pantry />, { path: '/food/pantry' })
    expect(el.textContent).toContain('3 of 4 portions left')
    await click(button(el, 'Log a portion'))
    const sheet = await openSheetEl()
    await click(button(sheet, 'Log it'))
    expect(mocks.rpc.called('diary.add')[0].items).toEqual([{ preparedId: 'b1', portions: 1 }])
  })

  it('marks an approximate row out with a tap, without inventing an amount', async () => {
    mocks.rpc = rpcTable({ ...table(), 'pantry.adjust': { ...rice, state: 'out' } })
    const { el } = await mount(<Pantry />, { path: '/food/pantry' })
    await click([...el.querySelectorAll('.nu-pl-card')].find(c => c.textContent.includes('Rice')))
    const sheet = await openSheetEl()
    expect(sheet.textContent).not.toContain('How much is left')
    await click(button(sheet, 'Out'))
    expect(mocks.rpc.called('pantry.adjust')[0]).toEqual({ id: 'p1', state: 'out', reason: 'adjust' })
  })

  it('shows the server message when the pantry cannot load', async () => {
    mocks.rpc = rpcTable({ 'pantry.list': () => { throw new Error('The database is locked') } })
    const { el } = await mount(<Pantry />, { path: '/food/pantry' })
    expect(el.querySelector('[role="alert"]').textContent).toContain('The database is locked')
  })
})
