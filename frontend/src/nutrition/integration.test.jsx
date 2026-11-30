// @vitest-environment happy-dom
// The app against the server's real response shapes (copied from api/test/nutrition-shapes.test.js):
// stock proposals confirmed with stock.apply, a batch prepared in "ask" mode, a recipe photo deleted
// after a save, the AI recipe draft handed to the editor, a shopping list renamed, plan entries as
// the server wants them, and the suggestion filters the server reads.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUI } from '../store/useUI.js'
import { button, cleanup, click, mount, openSheetEl, rpcTable, type } from './plan-test-utils.jsx'
import { groupProposals } from './components/logging.jsx'
import { stockAmount, stockText } from './util.js'

const mocks = vi.hoisted(() => ({ rpc: null }))
vi.mock('./api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null }))
vi.mock('../components/DateField.jsx', () => ({ default: () => <span /> }))
vi.mock('./components/FoodPicker.jsx', () => ({ pickFood: vi.fn(async () => null) }))

const { default: RecipeEdit } = await import('./views/RecipeEdit.jsx')
const { default: ShoppingList } = await import('./views/ShoppingList.jsx')
const { openPlanAdd } = await import('./components/PlanAdd.jsx')
const { openSuggest } = await import('./components/Suggest.jsx')

const N = { kcal: 110, protein: 23, carbs: 0, fat: 1.5, satFat: 0.4, fibre: 0, sugars: 0, salt: 0.1 }
const chicken = { id: 'f1', name: 'Chicken breast', basis: 'g', servings: [], per100: N }
const recipe = { id: 'r1', name: 'Chicken pasta', servings: 4, cookedWeight: 1200, tags: [], archived: false, photo: null, items: [{ id: 'i1', foodId: 'f1', quantity: 500, unit: 'g' }] }
const settings = (mode = 'off') => ({ meals: [{ id: 'lunch', name: 'Lunch', on: true }, { id: 'dinner', name: 'Dinner', on: true }], currency: 'GBP', stock: { mode } })

// What the server answers (nutrition-shapes.test.js): one proposal per food, with the pantry rows to take it from.
const PROPOSED = [{ diaryId: 'd1', foodId: 'f1', name: 'Chicken breast fillets', basis: 'g', amount: 125, deductions: [{ pantryId: 'pa', delta: -125, unit: 'g' }], shortfall: 0, untracked: false }]
const BATCH_PROPOSED = [{ preparedId: 'p1', foodId: 'f1', name: 'Chicken breast fillets', basis: 'g', amount: 500, deductions: [{ pantryId: 'pa', delta: -500, unit: 'g' }], shortfall: 0 }]

beforeEach(() => { useUI.setState({ sheets: [], toastMsg: '', toastAction: null }) })
afterEach(cleanup)

describe('stock lines', () => {
  it('say the food and the g/ml, whichever shape the server line has', () => {
    expect(stockText(PROPOSED[0])).toBe('Chicken breast fillets: 125 g')
    expect(stockText({ foodId: 'f1', name: 'Pasta', short: 100, unit: 'g' })).toBe('Pasta: 100 g')
    expect(stockText({ pantryId: 'a', delta: -0.5, unit: 'package', foodId: 'f1', name: 'Chicken', basis: 'g', amount: null })).toBe('Chicken: 0.5 package')
    expect(stockAmount({ name: 'x' })).toBe('')
  })
  it('proposals become one stock.apply per diary entry or batch, with the pantry rows only', () => {
    const two = [...PROPOSED, { ...PROPOSED[0], foodId: 'f2', name: 'Pasta', deductions: [{ pantryId: 'pb', delta: -80, unit: 'g' }] }, ...BATCH_PROPOSED]
    expect(groupProposals(two)).toEqual([
      { diaryId: 'd1', deductions: [{ pantryId: 'pa', delta: -125 }, { pantryId: 'pb', delta: -80 }] },
      { preparedId: 'p1', deductions: [{ pantryId: 'pa', delta: -500 }] },
    ])
  })
})

describe('stock mode "ask"', () => {
  const table = extra => ({ 'recipes.get': recipe, 'foods.get': chicken, 'settings.get': settings('ask'), 'ai.status': { available: false }, ...extra })
  const open = () => mount(<RecipeEdit />, { path: '/food/recipes/r1', pattern: '/food/recipes/:id' })

  it('logging a recipe serving shows what the pantry would give up, and stock.apply confirms it', async () => {
    mocks.rpc = rpcTable(table({ 'diary.add': { groupId: 'g1', entries: [{ totals: { kcal: 400 } }], stock: { applied: [], proposed: PROPOSED } }, 'stock.apply': { applied: [] } }))
    const { el } = await open()
    await click(button(el, 'Log a portion'))
    await click(button(await openSheetEl(), 'Log it'))
    const sheet = await openSheetEl()
    expect(sheet.textContent).toContain('Take this from your pantry?')
    expect(sheet.textContent).toContain('Chicken breast fillets')
    expect(sheet.textContent).toContain('125 g')
    await click(button(sheet, 'Update pantry'))
    expect(mocks.rpc.called('stock.apply')).toEqual([{ diaryId: 'd1', deductions: [{ pantryId: 'pa', delta: -125 }] }])
  })

  it('nothing is asked when the server proposes nothing', async () => {
    mocks.rpc = rpcTable(table({ 'diary.add': { groupId: 'g1', entries: [], stock: { applied: [], proposed: [] } } }))
    const { el } = await open()
    await click(button(el, 'Log a portion'))
    await click(button(await openSheetEl(), 'Log it'))
    expect(useUI.getState().sheets).toHaveLength(0)
  })

  it('preparing a batch offers ask mode, shows the proposals and confirms them with stock.apply', async () => {
    mocks.rpc = rpcTable(table({
      'recipes.prepare': { prepared: { id: 'p1', name: 'Chicken pasta', portionsTotal: 4, portionsLeft: 4, perPortion: N }, stock: { applied: [], proposed: BATCH_PROPOSED, shortfall: [] } },
      'stock.apply': { applied: [] },
    }))
    const { el } = await open()
    await click(button(el, 'Prepare a batch'))
    const sheet = await openSheetEl()
    expect(button(sheet, 'Ask me first').getAttribute('aria-pressed')).toBe('true')   // the profile's own setting is the starting point
    await click(button(sheet, 'Prepare batch'))
    expect(mocks.rpc.called('recipes.prepare')[0]).toMatchObject({ id: 'r1', stock: 'ask' })
    expect(sheet.textContent).toContain('Take these out of the pantry?')
    expect(sheet.textContent).toContain('Chicken breast fillets: 500 g')
    expect(mocks.rpc.called('stock.apply')).toEqual([])
    await click(button(sheet, 'Take them out'))
    expect(mocks.rpc.called('stock.apply')).toEqual([{ preparedId: 'p1', deductions: [{ pantryId: 'pa', delta: -500 }] }])
    expect(sheet.textContent).toContain('Taken out of the pantry')
    expect(sheet.textContent).not.toContain('Take these out')
  })
})

describe('RecipeEdit', () => {
  const open = (r, extra) => {
    mocks.rpc = rpcTable({ 'recipes.get': r, 'foods.get': chicken, 'settings.get': settings(), 'ai.status': { available: false }, 'photos.delete': { ok: true }, 'recipes.save': a => ({ ...r, ...a.recipe }), ...extra })
    return mount(<RecipeEdit />, { path: '/food/recipes/r1', pattern: '/food/recipes/:id' })
  }
  const removePhoto = el => [...el.querySelectorAll('.nu-pl-photo-btns button')].find(b => b.textContent === 'Remove')

  it('removing the photo deletes it from the server after a successful save, not before', async () => {
    const { el } = await open({ ...recipe, photo: 'p_old' })
    await click(removePhoto(el))
    expect(mocks.rpc.called('photos.delete')).toEqual([])
    await click(button(el, 'Save'))
    expect(mocks.rpc.called('recipes.save')[0].recipe.photo).toBeNull()
    expect(mocks.rpc.called('photos.delete')).toEqual([{ id: 'p_old' }])
  })

  it('a failed save keeps the old photo on the server', async () => {
    const { el } = await open({ ...recipe, photo: 'p_old' }, { 'recipes.save': () => { throw new Error('A recipe needs a name') } })
    await click(removePhoto(el))
    await click(button(el, 'Save'))
    expect(mocks.rpc.called('photos.delete')).toEqual([])
  })

  it('a photo that stays is not deleted', async () => {
    const { el } = await open({ ...recipe, photo: 'p_keep' })
    await type(el.querySelector('input.field'), 'Chicken pasta 2')
    await click(button(el, 'Save'))
    expect(mocks.rpc.called('recipes.save')).toHaveLength(1)
    expect(mocks.rpc.called('photos.delete')).toEqual([])
  })

  it('opens the AI recipe draft the server made ({ draft, unmatched } in the route state) and saves it without the computed parts', async () => {
    const draft = {
      id: null, name: 'Saffron chicken', description: '', servings: 2, prepMin: 10, cookMin: 20, instructions: 'Cook it.', difficulty: null, tags: ['quick'], storage: '',
      freezable: false, reheatable: true, rating: null, notes: '', cookedWeight: null, photo: null, archived: false,
      items: [{ id: null, foodId: 'f1', quantity: 300, unit: 'g', servingId: null, state: 'raw', note: '300 g chicken', alternatives: [] }],
      nutrition: { total: N, perServing: N, problems: [] },
    }
    mocks.rpc = rpcTable({ 'foods.get': chicken, 'settings.get': settings(), 'ai.status': { available: true }, 'recipes.save': a => ({ ...a.recipe, id: 'r9', items: [] }) })
    const { el } = await mount(<RecipeEdit />, { path: { pathname: '/food/recipes/new', state: { draft, unmatched: [{ said: 'a pinch of saffron', quantity: null, unit: null }] } }, pattern: '/food/recipes/:id' })
    expect(el.querySelector('input.field').value).toBe('Saffron chicken')
    expect(el.textContent).toContain('a pinch of saffron')
    await click(button(el, 'Save'))
    const sent = mocks.rpc.called('recipes.save')[0].recipe
    expect(sent).not.toHaveProperty('nutrition')
    expect(sent).toMatchObject({ name: 'Saffron chicken', servings: 2, prepMin: 10, tags: ['quick'] })
    expect(sent.items).toEqual([{ id: null, foodId: 'f1', quantity: 300, unit: 'g', servingId: null, state: 'raw', note: '300 g chicken', alternatives: [] }])
  })
})

describe('ShoppingList', () => {
  const item = { id: 'i1', listId: 'l1', foodId: null, name: 'Milk', checked: false, packs: 1, packageSize: null, quantity: null, unit: '', retailer: '', category: '', price: null, note: '', position: 0, source: 'manual', maybeHave: false }
  it('renames the list and makes it reusable with shopping.save', async () => {
    const list = { id: 'l1', name: 'Weekly shop', reusable: false, createdAt: 1, updatedAt: 1, items: [item] }
    mocks.rpc = rpcTable({ 'shopping.get': list, 'settings.get': settings(), 'shopping.save': a => ({ ...list, ...a.list }) })
    const { el } = await mount(<ShoppingList />, { path: '/food/shopping/l1', pattern: '/food/shopping/:id' })
    await click(button(el, 'List options'))
    await click(button(await openSheetEl(), 'Rename or change this list'))
    const sheet = await openSheetEl()
    await type(sheet.querySelector('input'), 'Sunday shop')
    await click(sheet.querySelector('[aria-label="Reusable list"]'))
    await click(button(sheet, 'Save'))
    expect(mocks.rpc.called('shopping.save')).toEqual([{ list: { id: 'l1', name: 'Sunday shop', reusable: true } }])
    expect(el.querySelector('h1').textContent).toBe('Sunday shop')
  })
})

describe('the meal plan, as the server wants entries', () => {
  const batch = { id: 'b1', recipeId: 'r1', name: 'Chicken pasta', portionsTotal: 4, portionsLeft: 3, perPortion: N, portionWeight: 300, location: 'fridge', madeOn: '2026-11-28', expires: null, notes: '', createdAt: 1 }
  const add = async tab => {
    mocks.rpc = rpcTable({
      'pantry.list': { items: [], prepared: [batch], alerts: { low: [], expiring: [], expired: [] } },
      'recipes.list': [{ ...recipe, nutrition: { perServing: N } }], 'plan.save': a => ({ id: 'm1', ...a.entry }),
    })
    openPlanAdd({ date: '2026-11-30', meal: 'dinner', meals: [{ id: 'dinner', name: 'Dinner', on: true }], onSaved: () => {} })
    const sheet = await openSheetEl()
    await click(button(sheet, tab))
    return sheet
  }
  it('a cooked batch is planned in portions', async () => {
    const sheet = await add('Batch')
    await click(sheet.querySelector('ul button.nu-pl-card'))
    await click(button(sheet, 'Add to plan'))
    expect(mocks.rpc.called('plan.save')).toEqual([{ entry: { date: '2026-11-30', meal: 'dinner', preparedId: 'b1', quantity: 1, unit: 'portion' } }])
  })
  it('leftovers are a recipe with the leftover flag, not a note on its own', async () => {
    const sheet = await add('Leftover')
    await click(sheet.querySelector('ul button.nu-pl-card'))
    await click(button(sheet, 'Add to plan'))
    expect(mocks.rpc.called('plan.save')).toEqual([{ entry: { date: '2026-11-30', meal: 'dinner', recipeId: 'r1', quantity: 1, unit: 'serving', leftover: true } }])
  })
})

describe('suggestion filters', () => {
  it('send the names the server reads: maxMinutes, batchDays, highProtein, readyNow, portable', async () => {
    mocks.rpc = rpcTable({ suggest: { remaining: { kcal: 800 }, filters: {}, results: [], ideas: [], ai: false }, 'ai.status': { available: false }, 'settings.get': settings() })
    openSuggest({ date: '2026-11-30', dayType: 'rest' })
    const el = await openSheetEl()
    for (const name of ['Under 20 min', 'Batch cook', 'High protein', 'Ready now', 'Portable, for work']) await click(button(el, name))
    expect(mocks.rpc.called('suggest').at(-1).filters).toEqual({ readyNow: true, maxMinutes: 20, highProtein: true, batchDays: 3, portable: true })
  })
})
