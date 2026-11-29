// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUI } from '../../store/useUI.js'
import { button, cleanup, click, openSheetEl, rpcTable, type } from '../plan-test-utils.jsx'

const mocks = vi.hoisted(() => ({ rpc: null }))
vi.mock('../api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null }))
vi.mock('../../components/DateField.jsx', () => ({ default: () => <span /> }))

const { openSuggest } = await import('./Suggest.jsx')

const per = { kcal: 500, protein: 40, carbs: 50, fat: 10 }
const answer = {
  remaining: { kcal: 800, protein: 65 },
  filters: {},
  results: [
    { kind: 'recipe', id: 'r2', name: 'Tuna wrap', perServing: per, minutes: 10, canMakeNow: true, missing: [], expiring: [], score: 3, reasons: ['Under 20 minutes'] },
    { kind: 'recipe', id: 'r3', name: 'Beef chilli', perServing: per, minutes: 45, canMakeNow: false, missing: [{ foodId: 'f9', name: 'Kidney beans' }], expiring: [], score: 2, reasons: [] },
    { kind: 'prepared', id: 'b1', name: 'Chicken pasta', perServing: per, minutes: 3, canMakeNow: true, missing: [], expiring: ['chicken'], score: 5, reasons: ['Cooked and ready'] },
  ],
  ideas: [{ name: 'Egg fried rice', why: 'Uses leftover rice' }], ai: false,
}
const table = (ai = false) => ({
  suggest: answer, 'ai.status': { available: ai, providerLabel: 'Test AI', sends: 'Your question and food names.' },
  'settings.get': { meals: [{ id: 'lunch', name: 'Lunch', on: true }, { id: 'dinner', name: 'Dinner', on: true }], currency: 'GBP' },
  'diary.add': { groupId: 'g', entries: [] }, 'shopping.lists': [{ id: 'l1', name: 'Weekly shop' }], 'shopping.item': x => x.item,
})
const show = async () => { openSuggest({ date: '2026-11-29', dayType: 'training' }); return openSheetEl() }

beforeEach(() => { mocks.rpc = rpcTable(table()) })
afterEach(cleanup)

describe('Suggest', () => {
  it('shows what is left, then cooked portions, then what can be made now, then what needs shopping', async () => {
    const el = await show()
    expect(el.textContent).toContain('800 kcal, 65 g protein')
    const heads = [...el.querySelectorAll('h4')].map(h => h.textContent)
    expect(heads).toEqual(['Already cooked', 'You can make now', 'Needs a few things', 'Ideas from the assistant'])
    expect(mocks.rpc.called('suggest')[0]).toEqual({ date: '2026-11-29', dayType: 'training', filters: {} })
    expect(el.querySelector('.nu-pl-ideas').textContent).toContain('not saved')
    expect(el.querySelector('.nu-pl-ideas').textContent).not.toMatch(/kcal/)
  })

  it('sends text without useAi when the AI is not set up', async () => {
    const el = await show()
    await type(el.querySelector('input[aria-label="Describe what you want"]'), 'I have 800 calories and 65 g of protein remaining')
    await click(button(el, 'Ask'))
    const last = mocks.rpc.called('suggest').at(-1)
    expect(last.text).toBe('I have 800 calories and 65 g of protein remaining')
    expect(last).not.toHaveProperty('useAi')
  })

  it('sends useAi only when the AI is available', async () => {
    mocks.rpc = rpcTable(table(true))
    const el = await show()
    await type(el.querySelector('input[aria-label="Ask the assistant"]'), 'what can I make before my chicken expires')
    await click(button(el, 'Ask'))
    expect(mocks.rpc.called('suggest').at(-1)).toMatchObject({ text: 'what can I make before my chicken expires', useAi: true })
  })

  it('asks again with a filter, including words to leave out', async () => {
    const el = await show()
    await click(button(el, 'Under 20 min'))
    await type(el.querySelector('input[aria-label="Leave out"]'), 'not onion')
    await click([...el.querySelectorAll('button')].find(b => b.textContent === 'Leave out'))
    expect(mocks.rpc.called('suggest').at(-1).filters).toEqual({ maxMinutes: 20, exclude: ['onion'] })
    expect(button(el, 'not onion')).toBeTruthy()
  })

  it('logs a portion of a cooked batch into the chosen meal', async () => {
    const el = await show()
    await click(button(el, 'Dinner'))
    await click(button(el, 'Log a portion'))
    expect(mocks.rpc.called('diary.add')[0]).toMatchObject({ date: '2026-11-29', meal: 'dinner', items: [{ preparedId: 'b1', portions: 1 }] })
  })

  it('adds the missing foods to a chosen list', async () => {
    const el = await show()
    await click(button(el, 'Add missing to shopping list'))
    await click(button(await openSheetEl(), 'Weekly shop'))
    expect(mocks.rpc.called('shopping.item')[0].item).toMatchObject({ listId: 'l1', foodId: 'f9', name: 'Kidney beans' })
    expect(useUI.getState().toastMsg).toContain('added')
  })

  it('shows the server message when suggestions fail', async () => {
    mocks.rpc = rpcTable({ ...table(), suggest: () => { throw new Error('Suggestions are unavailable') } })
    const el = await show()
    expect(el.querySelector('[role="alert"]').textContent).toContain('Suggestions are unavailable')
  })
})
