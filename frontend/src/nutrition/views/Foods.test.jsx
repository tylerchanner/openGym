// @vitest-environment happy-dom
// The food list: search, filters, sorting, favourites, per serving or per 100, and errors.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
import { rpc } from '../api.js'
import { useUI } from '../../store/useUI.js'
import { cleanup, click, fail, flush, mount, routes, SETTINGS, SHAKE, OATS, text } from '../testkit.jsx'
import Foods, { sortFoods } from './Foods.jsx'

const FOODS = [
  { ...SHAKE, lastUsedAt: 300, useCount: 2, kind: 'supplement', retailer: 'Aldi' },
  { ...OATS, favourite: false, lastUsedAt: 100, useCount: 50, kind: 'generic', verified: false },
  { id: 'f3', name: 'Old jam', basis: 'g', per100: { kcal: 250 }, servings: [], archived: true, lastUsedAt: 50, useCount: 1, kind: 'branded', verified: true },
]
const names = host => [...host.querySelectorAll('.nu-foodrow .nu-row-title')].map(n => n.textContent)

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'settings.get': SETTINGS, 'foods.search': a => a.includeArchived ? FOODS : FOODS.filter(f => !f.archived), 'foods.favourite': a => ({ id: a.id, favourite: a.favourite }) })
  rpc.mockClear()
})
afterEach(cleanup)

describe('Foods', () => {
  it('sorts by recent use, by how often, and by name; a search keeps the server\'s order', () => {
    expect(sortFoods(FOODS, 'recent').map(f => f.id)).toEqual(['f1', 'f2', 'f3'])
    expect(sortFoods(FOODS, 'frequent').map(f => f.id)).toEqual(['f2', 'f1', 'f3'])
    expect(sortFoods(FOODS, 'name').map(f => f.id)).toEqual(['f2', 'f3', 'f1'])
    expect(sortFoods([FOODS[2], FOODS[0]], 'name', true).map(f => f.id)).toEqual(['f3', 'f1'])
  })

  it('lists foods with their brand, shop and per-100 macros, archived ones hidden, unchecked ones marked', async () => {
    const host = mount(<Foods />)
    await flush()
    expect(names(host)).toEqual(['Protein shake', 'Oats'])
    expect(text(host)).toContain('Whey Co')
    expect(text(host)).toContain('Aldi')
    expect(text(host)).toContain('per 100 g: 400 kcal')
    expect(text(host)).toContain('Unchecked')
  })

  it('shows per serving when asked', async () => {
    const host = mount(<Foods />)
    await flush()
    await click(host, 'Per serving')
    expect(text(host)).toContain('1 scoop: 120 kcal')
  })

  it('the favourites and archived filters, and the kind chips', async () => {
    const host = mount(<Foods />)
    await flush()
    await click(host, 'Favourites')
    expect(names(host)).toEqual(['Protein shake'])
    await click(host, 'Archived')
    await flush()
    expect(rpc).toHaveBeenCalledWith('foods.search', { q: '', limit: 300, includeArchived: true })
    expect(names(host)).toEqual(['Old jam'])
    await click(host, 'All')
    await click(host, 'Generic')
    expect(names(host)).toEqual(['Oats'])
  })

  it('the star toggles the favourite and sends it', async () => {
    const host = mount(<Foods />)
    await flush()
    await click(host, 'Add Oats to favourites')
    expect(rpc).toHaveBeenCalledWith('foods.favourite', { id: 'f2', favourite: true })
    expect(host.querySelector('[aria-label="Remove Oats from favourites"]')).toBeTruthy()
  })

  it('an empty database says how to add food', async () => {
    routes(rpc, { 'settings.get': SETTINGS, 'foods.search': [] })
    const host = mount(<Foods />)
    await flush()
    expect(text(host)).toContain('No foods yet')
  })

  it('shows the server message when the list cannot load', async () => {
    routes(rpc, { 'settings.get': SETTINGS, 'foods.search': () => { throw fail('Nutrition is switched off on this server') } })
    const host = mount(<Foods />)
    await flush()
    expect(host.querySelector('[role=alert]').textContent).toContain('Nutrition is switched off on this server')
  })
})
