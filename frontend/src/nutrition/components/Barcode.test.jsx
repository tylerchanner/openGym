// @vitest-environment happy-dom
// Barcode: a food you already have is logged or opened, an Open Food Facts draft goes to FoodEdit
// to be checked, and a miss or an offline lookup says so plainly and offers the other ways in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
vi.mock('../../lib/nav.js', () => ({ nav: vi.fn(), onSheetEntry: () => false }))
vi.mock('../../lib/scan.js', () => ({ MODULE_MISSING: 'module-missing', scanCode: vi.fn(), webScanner: async () => true }))
vi.mock('../../components/CameraScan.jsx', async () => {
  const React = await import('react')
  return { default: ({ onFound }) => React.createElement('button', { onClick: () => onFound({ value: '5000000000017', fmt: 'ean13' }) }, 'fake-scan') }
})
import { rpc } from '../api.js'
import { nav } from '../../lib/nav.js'
import { useUI } from '../../store/useUI.js'
import { cleanup, click, fail, flush, mount, routes, SETTINGS, SHAKE, T, text, topSheet, type } from '../testkit.jsx'
import { cleanCode, openBarcode } from './Barcode.jsx'

const DRAFT = { name: 'Granola', brand: 'Sunny', barcode: '5000000000017', basis: 'g', packageSize: 500, per100: { kcal: 450, protein: 9, carbs: 62, fat: 17, satFat: null, fibre: null, sugars: 20, salt: 0.1 }, estimated: [], missing: ['satFat', 'fibre'], warnings: [] }
const base = { 'settings.get': SETTINGS, 'diary.add': { groupId: 'g1', entries: [{ totals: T(120) }], stock: { applied: [], proposed: [] } } }
const open = async () => { openBarcode({ date: '2026-11-29', meal: 'snacks' }); const s = topSheet(); await flush(); return s }

beforeEach(() => { useUI.setState({ sheets: [], toastMsg: '', toastAction: null }); rpc.mockReset(); nav.mockClear() })
afterEach(cleanup)

describe('barcodes', () => {
  it('only digits, 6 to 14 of them, are a product code', () => {
    expect(cleanCode(' 5000 0000 00017 ')).toBe('5000000000017')
    expect(cleanCode('abc')).toBeNull()
    expect(cleanCode('123')).toBeNull()
  })

  it('a scanned food you already have is logged with its serving', async () => {
    routes(rpc, { ...base, 'foods.barcode': { local: SHAKE, external: null } })
    const sheet = await open()
    await click(sheet, 'fake-scan')
    expect(rpc).toHaveBeenCalledWith('foods.barcode', { code: '5000000000017' })
    expect(text(sheet)).toContain('This is in your foods.')
    await click(sheet, 'Log to Snacks')
    expect(rpc.mock.calls.find(c => c[0] === 'diary.add')[1]).toMatchObject({ date: '2026-11-29', meal: 'snacks', items: [{ foodId: 'f1', quantity: 1, unit: 'serving', servingId: 's1' }] })
  })

  it('a typed code works the same, and opening the food goes to its page', async () => {
    routes(rpc, { ...base, 'foods.barcode': { local: SHAKE, external: null } })
    const sheet = await open()
    await type(sheet.querySelector('input[inputmode=numeric]'), '5000000000017')
    await click(sheet, 'Look up')
    await click(sheet, 'Open this food')
    expect(nav).toHaveBeenCalledWith('/food/foods/f1', undefined)
  })

  it('an Open Food Facts product arrives as a draft to check, not as a saved food', async () => {
    routes(rpc, { ...base, 'foods.barcode': { local: null, external: DRAFT } })
    const sheet = await open()
    await click(sheet, 'fake-scan')
    expect(text(sheet)).toContain('check them against the pack')
    expect(text(sheet)).toMatch(/Not found: saturates, fibre/)
    await click(sheet, 'Check and save')
    expect(nav).toHaveBeenCalledWith('/food/foods/new', { state: expect.objectContaining({ draft: expect.objectContaining({ name: 'Granola', barcode: '5000000000017' }) }) })
    expect(rpc.mock.calls.some(c => c[0] === 'foods.save')).toBe(false)
  })

  it('an unknown barcode says so and offers typing it in or photographing the label', async () => {
    routes(rpc, { ...base, 'foods.barcode': { local: null, external: null, error: 'Open Food Facts could not be reached' } })
    const sheet = await open()
    await click(sheet, 'fake-scan')
    expect(sheet.querySelector('[role=alert]').textContent).toContain('Open Food Facts could not be reached')
    expect(text(sheet)).toContain('Enter it by hand')
    expect(text(sheet)).toContain('Photograph the label')
    await click(sheet, 'Enter it by hand')
    expect(nav).toHaveBeenCalledWith('/food/foods/new', { state: expect.objectContaining({ draft: { barcode: '5000000000017' } }) })
  })

  it('a failed lookup shows the server\'s own message', async () => {
    routes(rpc, { ...base, 'foods.barcode': () => { throw fail('The lookup service did not answer', 'lookup-failed') } })
    const sheet = await open()
    await click(sheet, 'fake-scan')
    expect(sheet.querySelector('[role=alert]').textContent).toContain('The lookup service did not answer')
    expect(text(sheet)).toContain('Try again')
  })

  it('refuses something that is not a barcode without asking the server', async () => {
    routes(rpc, base)
    const sheet = await open()
    await type(sheet.querySelector('input[inputmode=numeric]'), '12ab')
    await click(sheet, 'Look up')
    expect(sheet.querySelector('[role=alert]').textContent).toContain('does not look like a product barcode')
    expect(rpc.mock.calls.some(c => c[0] === 'foods.barcode')).toBe(false)
  })
})
