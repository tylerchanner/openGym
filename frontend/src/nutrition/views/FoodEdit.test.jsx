// @vitest-environment happy-dom
// FoodEdit: unknown values stay null (never 0), missing and estimated values and a draft's
// warnings are shown before saving, and a draft is unverified until the switch is on.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router-dom'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(async () => null), download: vi.fn(), nutritionReachable: () => true }))
import { rpc } from '../api.js'
import { useUI } from '../../store/useUI.js'
import { cleanup, click, fail, flush, mount, routes, SETTINGS, SHAKE, text, type } from '../testkit.jsx'
import FoodEdit from './FoodEdit.jsx'

const DRAFT = {
  name: 'Crunchy granola', brand: 'Sunny', barcode: '5000000000017', basis: 'g', packageSize: 500, source: 'barcode',
  per100: { kcal: 450, protein: 9, carbs: 62, fat: 17, satFat: null, fibre: null, sugars: 20, salt: 0.1 },
  servings: [{ id: null, name: 'bowl', amount: 40, variable: false }],   // a Draft's servings, as the server sends them
  estimated: ['kcal'], missing: ['satFat', 'fibre'], warnings: ['kJ and kcal disagree: 1700 kJ is about 406 kcal, the label says 450'],
}
const saveCall = () => rpc.mock.calls.find(c => c[0] === 'foods.save')

const view = (state) => {
  const el = <Routes><Route path="/food/foods/:id" element={<FoodEdit />} /></Routes>
  // the history entry carries the draft, the way Barcode and LabelCapture navigate
  return mount(el, { route: { pathname: '/food/foods/new', state } })
}

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'settings.get': SETTINGS, 'foods.save': a => ({ ...a.food, id: 'new1', servings: (a.food.servings || []).map((s, i) => ({ ...s, id: 'sv' + i })) }), 'foods.get': SHAKE })
  rpc.mockClear()
})
afterEach(cleanup)

describe('FoodEdit', () => {
  it('shows what is unknown, what was worked out and the draft\'s warnings before anything is saved', async () => {
    const host = view({ draft: DRAFT })
    await flush()
    const t = text(host)
    expect(t).toContain('Check them against the pack')
    expect(t).toContain('kJ and kcal disagree')
    expect(t).toContain('est.')            // kcal was worked out from kJ
    expect(t).toMatch(/Unknown: saturates, fibre/)
    expect(host.querySelectorAll('.nu-missing').length).toBeGreaterThan(1)
    // the per serving column comes from the shared core: 40 g of 450 kcal/100 g
    expect(t).toContain('per serving (40 g)')
    expect(t).toContain('180')
  })

  it('keeps unknown values null on save, not 0', async () => {
    const host = view({ draft: DRAFT })
    await flush()
    await click(host, 'Save food')
    const food = saveCall()[1].food
    expect(food.per100.fibre).toBeNull()
    expect(food.per100.satFat).toBeNull()
    expect(food.per100.kcal).toBe(450)
    expect(food.servings).toEqual([{ name: 'bowl', amount: 40, variable: false }])
    expect(food.packageSize).toBe(500)
    expect(food).not.toHaveProperty('estimated')
    expect(food).not.toHaveProperty('warnings')
  })

  it('a draft is unverified until the person switches Verified on', async () => {
    const host = view({ draft: DRAFT })
    await flush()
    await click(host, 'Save food')
    expect(saveCall()[1].food.verified).toBe(false)
    cleanup(); rpc.mockClear()
    const again = view({ draft: DRAFT })
    await flush()
    await click(again, /Verified: I checked/)
    await click(again, 'Save food')
    expect(saveCall()[1].food.verified).toBe(true)
  })

  it('editing a value clears the estimated mark and a cleared box goes back to null', async () => {
    const host = view({ draft: DRAFT })
    await flush()
    const kcal = [...host.querySelectorAll('label.nu-label')].find(l => l.textContent.startsWith('Calories')).querySelector('input')
    await type(kcal, '')
    expect(text(host)).not.toMatch(/Calories kcal\s*est\./)
    await click(host, 'Save food')
    expect(saveCall()[1].food.per100.kcal).toBeNull()
  })

  it('a blank new food needs a name and says so', async () => {
    const host = view(undefined)
    await flush()
    await click(host, 'Save food')
    expect(host.querySelector('[role=alert]').textContent).toContain('name')
    expect(saveCall()).toBeUndefined()
  })

  it('warns live when per-serving numbers have been typed into the per-100 boxes', async () => {
    const host = view(undefined)
    await flush()
    const box = name => [...host.querySelectorAll('label.nu-label')].find(l => l.textContent.startsWith(name)).querySelector('input')
    await type(box('Protein'), '80')
    await type(box('Carbohydrate'), '60')
    await type(box('Fat'), '30')
    expect(host.querySelector('.nu-warn').textContent).toMatch(/add up to/)
  })

  it('adds a serving by name and weight, and sends it', async () => {
    const host = view(undefined)
    await flush()
    await type(host.querySelector('input[maxlength="120"]'), 'Whey')
    await click(host, 'scoop')
    const w = host.querySelector('.nu-serving .num')
    await type(w, '30')
    await click(host, 'Save food')
    expect(saveCall()[1].food.servings).toEqual([{ name: 'scoop', amount: 30, variable: false }])
    expect(saveCall()[1].food.name).toBe('Whey')
  })

  it('shows the server\'s message when saving fails', async () => {
    routes(rpc, { 'settings.get': SETTINGS, 'foods.save': () => { throw fail('fibre per 100 cannot be 140', 'bad-args') } })
    const host = view({ draft: DRAFT })
    await flush()
    await click(host, 'Save food')
    expect(host.querySelector('[role=alert]').textContent).toContain('fibre per 100 cannot be 140')
  })
})
