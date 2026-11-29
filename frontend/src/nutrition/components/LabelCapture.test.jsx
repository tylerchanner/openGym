// @vitest-environment happy-dom
// LabelCapture: per 100 / per serving / per pack are separate columns, missing and estimated
// values and warnings are listed, a meal deal logs as one meal, and a model that cannot see
// pictures falls back to a blank food with the photo attached.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
vi.mock('../../lib/nav.js', () => ({ nav: vi.fn(), onSheetEntry: () => false }))
vi.mock('../util.js', async orig => ({ ...(await orig()), compressPhoto: vi.fn(async () => 'data:image/jpeg;base64,AAAA') }))
import { rpc, rpcAi } from '../api.js'
import { nav } from '../../lib/nav.js'
import { useUI } from '../../store/useUI.js'
import { cleanup, click, fail, flush, mount, routes, SETTINGS, T, text, topSheet } from '../testkit.jsx'
import { openLabelCapture } from './LabelCapture.jsx'

const WRAP = {
  name: 'Chicken wrap', brand: 'Deli', basis: 'g', packageSize: 250, source: 'label',
  per100: { kcal: 200, protein: 10, carbs: 25, fat: 6, satFat: 2, fibre: null, sugars: 3, salt: 1.1 },
  servings: [{ name: 'serving', amount: 125, variable: false }],
  estimated: ['kcal'], missing: ['fibre'], warnings: ['sugars are more than total carbohydrate'],
}
const CRISPS = { name: 'Crisps', brand: '', basis: 'g', packageSize: 30, source: 'label', per100: { kcal: 500, protein: 6, carbs: 50, fat: 30, satFat: null, fibre: null, sugars: null, salt: null }, servings: [], estimated: [], missing: [], warnings: [] }

const open = async (args = {}) => {
  openLabelCapture({ date: '2026-11-29', meal: 'lunch', ...args })
  const sheet = topSheet()
  await flush()
  return sheet
}
const addPhoto = async sheet => {
  const input = sheet.querySelector('input[type=file]:not([multiple])')
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'label.jpg', { type: 'image/jpeg' })], configurable: true })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
}

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'settings.get': SETTINGS, 'ai.status': { available: true }, 'photos.put': { id: 'p1' },
    'foods.save': a => ({ ...a.food, id: 'sv-' + a.food.name, servings: (a.food.servings || []).map((s, i) => ({ ...s, id: 'sx' + i })) }),
    'diary.add': { groupId: 'g3', entries: [{ totals: T(300) }], stock: { applied: [], proposed: [] } } })
  rpc.mockClear(); rpcAi.mockReset(); nav.mockClear()
})
afterEach(cleanup)

describe('LabelCapture', () => {
  it('shows per 100, per serving and per pack apart, with the gaps and warnings said out loud', async () => {
    rpcAi.mockResolvedValue({ products: [WRAP] })
    const sheet = await open()
    await addPhoto(sheet)
    await click(sheet, 'Read the label')
    await flush()
    expect(rpcAi).toHaveBeenCalledWith('ai.label', { images: ['data:image/jpeg;base64,AAAA'] })
    const heads = [...sheet.querySelectorAll('thead th')].map(h => h.textContent)
    expect(heads).toEqual(['Nutrient', 'per 100 g', 'per serving (125 g)', 'per pack (250 g)'])
    const row = label => [...sheet.querySelectorAll('tbody tr')].find(r => r.querySelector('th').textContent.startsWith(label))
    const cells = label => [...row(label).querySelectorAll('td')].map(c => c.textContent)
    expect(cells('Calories')[0]).toContain('200')
    expect(cells('Calories')[1]).toContain('250')   // 125 g, worked out by the core
    expect(cells('Calories')[2]).toContain('500')   // the whole 250 g pack
    expect(cells('Fibre')).toEqual(['?', '?', '?'])  // unknown is not 0
    expect(cells('Energy')[0]).toContain('837')     // kJ from kcal, marked as worked out
    expect(text(sheet)).toContain('sugars are more than total carbohydrate')
    expect(text(sheet)).toMatch(/Not found: fibre/)
    expect(text(sheet)).toMatch(/Worked out from other values: calories/)
  })

  it('"Log now" saves the product unverified and logs one serving', async () => {
    rpcAi.mockResolvedValue({ products: [WRAP] })
    const sheet = await open()
    await addPhoto(sheet)
    await click(sheet, 'Read the label')
    await flush()
    await click(sheet, 'Log now')
    const saved = rpc.mock.calls.find(c => c[0] === 'foods.save')[1].food
    expect(saved.verified).toBe(false)
    expect(saved.per100.fibre).toBeNull()
    const add = rpc.mock.calls.find(c => c[0] === 'diary.add')[1]
    expect(add).toMatchObject({ date: '2026-11-29', meal: 'lunch', source: 'photo' })
    expect(add.items).toEqual([{ foodId: 'sv-Chicken wrap', quantity: 1, unit: 'serving', servingId: 'sx0' }])
  })

  it('a meal deal logs all its items into one meal in one call', async () => {
    rpcAi.mockResolvedValue({ products: [WRAP, CRISPS] })
    const sheet = await open()
    await addPhoto(sheet)
    await click(sheet, 'Read the label')
    await flush()
    await click(sheet, /^Log 2 items to Lunch/)
    const adds = rpc.mock.calls.filter(c => c[0] === 'diary.add')
    expect(adds).toHaveLength(1)
    expect(adds[0][1].items).toEqual([
      { foodId: 'sv-Chicken wrap', quantity: 1, unit: 'serving', servingId: 'sx0' },
      { foodId: 'sv-Crisps', quantity: 1, unit: 'package' },   // no serving: the whole 30 g bag
    ])
  })

  it('"Save as food" opens a food prefilled with the draft', async () => {
    rpcAi.mockResolvedValue({ products: [WRAP] })
    const sheet = await open()
    await addPhoto(sheet)
    await click(sheet, 'Read the label')
    await flush()
    await click(sheet, 'Save as food')
    expect(nav).toHaveBeenCalledWith('/food/foods/new', { state: expect.objectContaining({ draft: expect.objectContaining({ name: 'Chicken wrap', missing: ['fibre'] }) }) })
  })

  it('an AI that cannot see pictures: a blank food with the photo attached, and the reason', async () => {
    rpcAi.mockRejectedValue(fail('This model does not accept images', 'ai-no-vision'))
    const sheet = await open()
    await addPhoto(sheet)
    await click(sheet, 'Read the label')
    await flush()
    expect(rpc).toHaveBeenCalledWith('photos.put', { dataUrl: 'data:image/jpeg;base64,AAAA', kind: 'label' })
    const [to, opts] = nav.mock.calls.at(-1)
    expect(to).toBe('/food/foods/new')
    expect(opts.state.draft).toEqual({ labelPhoto: 'p1' })
    expect(opts.state.note).toMatch(/cannot read pictures/)
  })

  it('with no AI at all it says so and offers the photo-only path', async () => {
    routes(rpc, { 'settings.get': SETTINGS, 'ai.status': { available: false }, 'photos.put': { id: 'p2' } })
    const sheet = await open()
    expect(text(sheet)).toContain('Admin, AI Coach')
    await addPhoto(sheet)
    await click(sheet, 'Add the photo to a new food')
    await flush()
    expect(nav.mock.calls.at(-1)[1].state.draft).toEqual({ labelPhoto: 'p2' })
  })

  it('shows the server message when reading fails, and stays on the photos', async () => {
    rpcAi.mockRejectedValue(fail('The AI took too long. Try again.', 'ai-failed'))
    const sheet = await open()
    await addPhoto(sheet)
    await click(sheet, 'Read the label')
    await flush()
    expect(sheet.querySelector('[role=alert]').textContent).toContain('The AI took too long')
    expect(text(sheet)).toContain('Read the label')
  })
})
