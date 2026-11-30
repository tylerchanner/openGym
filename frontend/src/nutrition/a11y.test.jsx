// @vitest-environment happy-dom
// Every input, textarea and select in the Food screens has a name a screen reader can say: an
// aria-label, an aria-labelledby that points at text, or a <label for>. (A label that merely wraps
// the field is not enough for every assistive tool, so it does not count here.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, mount, rpcTable } from './plan-test-utils.jsx'

const mocks = vi.hoisted(() => ({ rpc: null }))
vi.mock('./api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null, download: vi.fn(), nutritionReachable: () => true }))
vi.mock('./components/FoodPicker.jsx', () => ({ pickFood: vi.fn(async () => null) }))

const { default: RecipeEdit } = await import('./views/RecipeEdit.jsx')
const { default: FoodEdit } = await import('./views/FoodEdit.jsx')
const { default: NutritionSettings } = await import('./views/NutritionSettings.jsx')

const N = { kcal: 110, protein: 23, carbs: 0, fat: 1.5, satFat: 0.4, fibre: 0, sugars: 0, salt: 0.1 }
const chicken = { id: 'f1', name: 'Chicken breast', brand: '', basis: 'g', per100: N, servings: [{ id: 's1', name: 'fillet', amount: 150, variable: false }], aliases: ['chicken'], packageSize: 650, price: 4.5, kind: 'generic', source: 'manual', verified: true }
const recipe = { id: 'r1', name: 'Chicken pasta', servings: 4, cookedWeight: 1200, tags: ['batch'], archived: false, photo: null, prepMin: 10, cookMin: 30, items: [{ id: 'i1', foodId: 'f1', quantity: 500, unit: 'g', alternatives: [] }] }
const SETTINGS = { targets: { mode: 'same', rest: { kcal: 2200, protein: 150, carbs: 250, fat: 70, fibre: 30 }, training: {}, exerciseCalories: false },
  meals: [{ id: 'lunch', name: 'Lunch', on: true }], preferences: { goals: [], likes: [], dislikes: [], avoid: [], notes: '', mealsPerDay: null, highProtein: false },
  ai: { instantLog: false, keepPhotos: false }, stock: { mode: 'off' }, currency: 'GBP' }
const table = () => ({
  'recipes.get': recipe, 'foods.get': chicken, 'settings.get': SETTINGS, 'ai.status': { available: true, providerLabel: 'Test AI', sends: 'Your request goes to Test AI.' },
})

/** The name an assistive tool is given, only from explicit sources. */
const nameOf = el => {
  const aria = (el.getAttribute('aria-label') || '').trim()
  if (aria) return aria
  const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(i => document.getElementById(i)?.textContent || '').join(' ').trim()
  if (by) return by
  if (el.id) return [...document.querySelectorAll('label[for]')].filter(l => l.getAttribute('for') === el.id).map(l => l.textContent).join(' ').trim()
  return ''
}
const unnamed = root => [...root.querySelectorAll('input, textarea, select')].filter(e => e.type !== 'hidden' && !nameOf(e))
  .map(e => `<${e.tagName.toLowerCase()}${e.type ? ' ' + e.type : ''}> near "${(e.closest('label,.nu-pl-field,.nu-label,section,div')?.textContent || '').slice(0, 50)}"`)

beforeEach(() => { mocks.rpc = rpcTable(table()) })
afterEach(cleanup)

describe('every input in the Food area has a name', () => {
  it('RecipeEdit (an existing recipe)', async () => {
    const { el } = await mount(<RecipeEdit />, { path: '/food/recipes/r1', pattern: '/food/recipes/:id' })
    expect(el.querySelectorAll('input, textarea').length).toBeGreaterThan(8)
    expect(unnamed(el)).toEqual([])
  })
  it('RecipeEdit (a new one)', async () => {
    const { el } = await mount(<RecipeEdit />, { path: '/food/recipes/new', pattern: '/food/recipes/:id' })
    expect(unnamed(el)).toEqual([])
  })
  it('FoodEdit', async () => {
    const { el } = await mount(<FoodEdit />, { path: '/food/foods/f1', pattern: '/food/foods/:id' })
    expect(el.querySelectorAll('input, textarea').length).toBeGreaterThan(8)
    expect(unnamed(el)).toEqual([])
  })
  it('NutritionSettings', async () => {
    const { el } = await mount(<NutritionSettings />, { path: '/food/settings' })
    expect(el.querySelectorAll('input, textarea').length).toBeGreaterThan(8)
    expect(unnamed(el)).toEqual([])
  })
})

describe('and the other screens, with some data on them', () => {
  const list = { id: 'l1', name: 'Weekly shop', reusable: false, items: [{ id: 'i1', listId: 'l1', foodId: null, name: 'Milk', checked: false, packs: 1, packageSize: null, quantity: null, unit: '', retailer: '', category: '', price: null, note: '', position: 0, source: 'manual', maybeHave: false }] }
  const more = () => ({
    ...table(), 'foods.search': [chicken], 'foods.quick': { favourites: [chicken], recent: [], frequent: [], recipes: [], templates: [], prepared: [] },
    'recipes.list': [recipe], 'shopping.lists': [{ id: 'l1', name: 'Weekly shop', reusable: false, itemCount: 1, checkedCount: 0 }], 'shopping.frequent': [], 'shopping.get': list,
    'pantry.list': { items: [], prepared: [], alerts: { low: [], expiring: [], expired: [] } },
  })
  const screens = [
    ['Foods', () => import('./views/Foods.jsx'), '/food/foods', '*'],
    ['Recipes', () => import('./views/Recipes.jsx'), '/food/recipes', '*'],
    ['Shopping', () => import('./views/Shopping.jsx'), '/food/shopping', '*'],
    ['ShoppingList', () => import('./views/ShoppingList.jsx'), '/food/shopping/l1', '/food/shopping/:id'],
    ['Pantry', () => import('./views/Pantry.jsx'), '/food/pantry', '*'],
    ['Assistant', () => import('./views/Assistant.jsx'), '/food/assistant', '*'],
  ]
  for (const [name, load, path, pattern] of screens) {
    it(name, async () => {
      mocks.rpc = rpcTable(more())
      const { default: Screen } = await load()
      const { el } = await mount(<Screen />, { path, pattern })
      expect(el.textContent.length).toBeGreaterThan(20)
      expect(unnamed(el)).toEqual([])
    })
  }
})
