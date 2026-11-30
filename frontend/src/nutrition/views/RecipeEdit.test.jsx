// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { button, cleanup, click, mount, openSheetEl, rpcTable } from '../plan-test-utils.jsx'

const mocks = vi.hoisted(() => ({ rpc: null }))
vi.mock('../api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null }))
vi.mock('../../components/DateField.jsx', () => ({ default: () => <span data-testid="datefield" /> }))
vi.mock('../components/FoodPicker.jsx', () => ({ pickFood: vi.fn(async () => null) }))

const { default: RecipeEdit } = await import('./RecipeEdit.jsx')

const chicken = { id: 'f1', name: 'Chicken breast', basis: 'g', servings: [], per100: { kcal: 110, protein: 23, carbs: 0, fat: 1.5, satFat: 0.4, fibre: 0, sugars: 0, salt: 0.1 } }
const pasta = { id: 'f2', name: 'Pasta', basis: 'g', servings: [], per100: { kcal: 350, protein: 12, carbs: 72, fat: 1.5, satFat: 0.3, fibre: 3, sugars: 3, salt: 0 } }
const recipe = {
  id: 'r1', name: 'Chicken pasta', servings: 4, cookedWeight: 1200, tags: [], archived: false,
  items: [{ id: 'i1', foodId: 'f1', quantity: 500, unit: 'g' }, { id: 'i2', foodId: 'f2', quantity: 300, unit: 'g' }],
}
const table = extra => ({
  'recipes.get': recipe,
  'foods.get': ({ id }) => ({ f1: chicken, f2: pasta }[id]),
  'settings.get': { meals: [{ id: 'lunch', name: 'Lunch', on: true }, { id: 'dinner', name: 'Dinner', on: true }], currency: 'GBP', stock: { mode: 'auto' } },
  'ai.status': { available: false },
  ...extra,
})
const open = () => mount(<RecipeEdit />, { path: '/food/recipes/r1', pattern: '/food/recipes/:id' })

beforeEach(() => { mocks.rpc = rpcTable(table()) })
afterEach(cleanup)

describe('RecipeEdit', () => {
  it('shows per-serving values worked out from the ingredients', async () => {
    const { el } = await open()
    // 500 g chicken + 300 g pasta = 1600 kcal over 4 servings
    expect(el.textContent).toContain('Per serving')
    expect(el.textContent).toContain('400 kcal')
    expect(el.textContent).toContain('Whole recipe')
    expect(el.textContent).toContain('1,600 kcal')
    expect(el.textContent).toContain('Per 100 g cooked')
    expect(el.textContent).not.toContain('not counted yet')
  })

  it('lists an ingredient it cannot count instead of hiding it', async () => {
    mocks.rpc = rpcTable(table({ 'foods.get': ({ id }) => (id === 'f1' ? chicken : Promise.reject(new Error('no such food'))) }))
    const { el } = await open()
    expect(el.textContent).toContain('These ingredients are not counted yet')
  })

  it('logs a portion as servings, into the chosen meal', async () => {
    const { el } = await open()
    await click(button(el, 'Log a portion'))
    const sheet = await openSheetEl()
    await click(button(sheet, 'Dinner'))
    await click(button(sheet, 'Log it'))
    const [args] = mocks.rpc.called('diary.add')
    expect(args.items).toEqual([{ recipeId: 'r1', servings: 1 }])
    expect(args.meal).toBe('dinner')
    expect(args.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('logs a portion by grams of the cooked batch', async () => {
    const { el } = await open()
    await click(button(el, 'Log a portion'))
    const sheet = await openSheetEl()
    await click(button(sheet, 'Grams of the batch'))
    await click(button(sheet, 'Log it'))
    const [args] = mocks.rpc.called('diary.add')
    expect(args.items).toEqual([{ recipeId: 'r1', grams: 300 }])
  })

  it('prepares a batch and shows what was deducted and what was short', async () => {
    mocks.rpc = rpcTable(table({
      'recipes.prepare': {
        prepared: { id: 'p1', name: 'Chicken pasta', portionsTotal: 4, portionsLeft: 4, perPortion: { kcal: 400, protein: 38, carbs: 50, fat: 6 } },
        // the server's lines (api/test/nutrition-shapes.test.js): every one names its food
        stock: { applied: [{ preparedId: 'p1', pantryId: 'a', delta: -500, unit: 'g', foodId: 'f1', name: 'Chicken breast fillets', basis: 'g', amount: 500 }], proposed: [], shortfall: [{ foodId: 'f2', name: 'Pasta', short: 100, unit: 'g' }] },
      },
    }))
    const { el } = await open()
    await click(button(el, 'Prepare a batch'))
    const sheet = await openSheetEl()
    await click(button(sheet, 'Prepare batch'))
    expect(mocks.rpc.called('recipes.prepare')[0]).toMatchObject({ id: 'r1', servings: 4, cookedWeight: 1200, stock: 'auto' })
    const text = sheet.textContent
    expect(text).toContain('4 portions')
    expect(text).toContain('Taken out of the pantry')
    expect(text).toContain('Chicken breast fillets: 500 g')
    expect(text).not.toContain('An ingredient')
    expect(text).toContain('Not enough in the pantry')
    expect(text).toContain('Pasta: 100 g')
  })

  it('shows the server message when saving fails', async () => {
    mocks.rpc = rpcTable(table({ 'recipes.save': () => { throw new Error('A recipe needs a name') } }))
    const { el } = await open()
    const name = el.querySelector('input.field')
    const { type } = await import('../plan-test-utils.jsx')
    await type(name, 'Chicken pasta 2')
    await click(button(el, 'Save'))
    expect(el.querySelector('[role="alert"]').textContent).toContain('A recipe needs a name')
  })
})
