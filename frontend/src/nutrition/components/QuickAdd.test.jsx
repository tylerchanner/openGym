// @vitest-environment happy-dom
// Quick add: a saved food with a serving is logged in three taps (open, the food, Log), with the
// right diary.add arguments, quarter and half steps, several foods into one meal, and Undo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
import { rpc } from '../api.js'
import { useUI } from '../../store/useUI.js'
import { btn, cleanup, click, flush, later, mount, routes, SETTINGS, SHAKE, OATS, T, text, topSheet, type } from '../testkit.jsx'
import { openQuickAdd } from './QuickAdd.jsx'

const QUICK = { favourites: [SHAKE], recent: [OATS], frequent: [], recipes: [], templates: [], prepared: [] }
const ADDED = { groupId: 'g1', entries: [{ totals: T(120, 24) }], stock: { applied: [], proposed: [] } }

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'settings.get': SETTINGS, 'foods.quick': QUICK, 'diary.add': ADDED, 'diary.delete': { deleted: 1, restored: 0 }, 'foods.search': [OATS] })
  rpc.mockClear()
})
afterEach(cleanup)

const open = async (args = {}) => { openQuickAdd({ date: '2026-11-29', meal: 'snacks', ...args }); const sheet = topSheet(); await flush(); return sheet }
const addCall = () => rpc.mock.calls.find(c => c[0] === 'diary.add')

describe('Quick add', () => {
  it('logs a saved food with a serving in three taps: open, the food, Log', async () => {
    let taps = 1   // opening the sheet from Today is the first
    const sheet = await open()
    expect(text(sheet)).toContain('Protein shake')
    await click(sheet, /^Protein shake/); taps++
    expect(text(sheet)).toContain('120 kcal')   // one scoop is 30 g of 400 kcal per 100 g, from the core
    await click(sheet, /^Log/); taps++
    expect(taps).toBe(3)
    expect(addCall()[1]).toEqual({ date: '2026-11-29', meal: 'snacks', items: [{ foodId: 'f1', quantity: 1, unit: 'serving', servingId: 's1' }], source: 'manual' })
    expect(useUI.getState().sheets).toHaveLength(0)
    expect(useUI.getState().toastMsg).toContain('Logged to Snacks')
  })

  it('steps servings in quarters below one and halves above, and sends the fraction', async () => {
    const sheet = await open()
    await click(sheet, /^Protein shake/)
    await click(sheet, 'Decrease amount of Protein shake')
    expect(text(sheet)).toContain('90 kcal')   // 0.75 scoop
    await click(sheet, 'Increase amount of Protein shake')   // 0.75 -> 1
    await click(sheet, 'Increase amount of Protein shake')   // 1 -> 1.5
    expect(text(sheet)).toContain('180 kcal')
    await click(sheet, /^Log/)
    expect(addCall()[1].items).toEqual([{ foodId: 'f1', quantity: 1.5, unit: 'serving', servingId: 's1' }])
  })

  it('logs several foods at once into the one meal, grams for a food with no serving', async () => {
    const sheet = await open()
    await click(sheet, /^Protein shake/)
    await click(sheet, 'Recent')
    await click(sheet, /^Oats/)
    await click(sheet, /^Log 2 items/)
    const a = addCall()[1]
    expect(a.meal).toBe('snacks')
    expect(a.items).toEqual([{ foodId: 'f1', quantity: 1, unit: 'serving', servingId: 's1' }, { foodId: 'f2', quantity: 100, unit: 'g' }])
  })

  it('searches while typing', async () => {
    const sheet = await open()
    await type(sheet.querySelector('input[type=text], input:not([type])'), 'oat')
    await later(260)
    expect(rpc).toHaveBeenCalledWith('foods.search', { q: 'oat', limit: 30 })
    expect(text(sheet)).toContain('Oats')
  })

  it('Undo in the toast deletes exactly what was logged, by its group', async () => {
    const sheet = await open()
    await click(sheet, /^Protein shake/)
    await click(sheet, /^Log/)
    const action = useUI.getState().toastAction
    expect(action.label).toBe('Undo')
    await (async () => { await action.run(); await flush() })()
    expect(rpc).toHaveBeenCalledWith('diary.delete', { groupId: 'g1' })
  })

  it('quick calories sends only what was typed, nothing invented', async () => {
    const sheet = await open({ mode: 'calories' })
    const [name, kcal] = [...sheet.querySelectorAll('input')]
    await type(name, 'Flapjack')
    await type(kcal, '250')
    await click(sheet, 'Log')
    expect(addCall()[1].items).toEqual([{ quick: { name: 'Flapjack', kcal: 250 } }])
  })

  it('shows the server message when logging fails and stays open', async () => {
    rpc.mockImplementation((op) => op === 'diary.add' ? Promise.reject(new Error('Pantry is full of nonsense')) : Promise.resolve(op === 'settings.get' ? SETTINGS : QUICK))
    const sheet = await open()
    await click(sheet, /^Protein shake/)
    await click(sheet, /^Log/)
    expect(sheet.querySelector('[role=alert]').textContent).toContain('Pantry is full of nonsense')
    expect(useUI.getState().sheets).toHaveLength(1)
  })

  it('the meal is one tap to change', async () => {
    const sheet = await open()
    await click(sheet, 'Meal: Snacks')
    const picker = topSheet()
    await click(picker, 'Dinner')
    await click(sheet, /^Protein shake/)
    await click(sheet, /^Log/)
    expect(addCall()[1].meal).toBe('dinner')
  })
})
