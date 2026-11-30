// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUI } from '../../store/useUI.js'
import { button, buttons, cleanup, click, flush, mount, openSheetEl, rpcTable } from '../plan-test-utils.jsx'

const mocks = vi.hoisted(() => ({ rpc: null }))
vi.mock('../api.js', () => ({ rpc: (...a) => mocks.rpc(...a), rpcAi: (...a) => mocks.rpc(...a), photoUrl: async () => null }))
vi.mock('../components/FoodPicker.jsx', () => ({ pickFood: vi.fn(async () => null) }))

const { default: ShoppingList } = await import('./ShoppingList.jsx')

// The server's ShoppingItem (shopping.get), pack size and maybeHave included.
const item = (id, name, o = {}) => ({ id, listId: 'l1', foodId: null, name, checked: false, packs: 1, packageSize: null, quantity: null, unit: '', retailer: 'Aldi', category: 'Dairy', price: null, note: '', position: 0, source: 'manual', maybeHave: false, ...o })
const list = () => ({
  id: 'l1', name: 'Weekly shop', reusable: false,
  items: [
    item('1', 'Milk', { price: 1.2 }),
    item('2', 'Chicken breast', { category: 'Meat', price: 3, packs: 2, quantity: 900, unit: 'g', packageSize: 500 }),
    item('3', 'Batteries', { retailer: '', category: '' }),
    item('4', 'Rice', { category: 'Cupboard', source: 'plan', note: 'You may already have some', maybeHave: true }),
    item('5', 'Eggs', { checked: true }),
  ],
})
const open = (state) => mount(<ShoppingList />, { path: { pathname: '/food/shopping/l1', state }, pattern: '/food/shopping/:id' })
const row = (el, name) => [...el.querySelectorAll('.nu-pl-shop')].find(r => r.textContent.includes(name))

beforeEach(() => { sessionStorage.clear(); mocks.rpc = rpcTable({ 'shopping.get': list, 'settings.get': { currency: 'GBP', meals: [] }, 'shopping.item': x => x.item, 'shopping.toPantry': [{}, {}] }) })
afterEach(cleanup)

describe('ShoppingList', () => {
  it('groups by shop then aisle, and only unticked rows are in the groups', async () => {
    const { el } = await open()
    const heads = [...el.querySelectorAll('.nu-pl-group h2')].map(h => h.textContent)
    expect(heads).toEqual(['Aldi', 'Any shop'])
    expect([...el.querySelectorAll('.nu-pl-group h3')].map(h => h.textContent)).toEqual(['Cupboard', 'Dairy', 'Meat'])
    expect(row(el, 'Eggs')).toBeUndefined()           // in the collapsed trolley
    expect(el.textContent).toContain('4 left to buy')
    expect(el.textContent).toContain('4.20')           // 1.20 + 3.00, the unticked rows with a price
    expect(el.textContent).toContain('2 x 500 g')
    expect(el.textContent).toContain('Maybe have')
  })

  it('can group by aisle alone', async () => {
    const { el } = await open()
    await click(button(el, 'By aisle'))
    expect([...el.querySelectorAll('.nu-pl-group h2')].map(h => h.textContent)).toEqual(['Cupboard', 'Dairy', 'Meat', 'Other'])
  })

  it('ticks at once and sinks the row into the trolley, before the server answers', async () => {
    let answer
    mocks.rpc = rpcTable({ 'shopping.get': list, 'settings.get': { currency: 'GBP', meals: [] }, 'shopping.item': () => new Promise(r => { answer = r }) })
    const { el } = await open()
    await click(row(el, 'Milk').querySelector('.nu-pl-shop-main'))
    expect(answer).toBeTypeOf('function')                // the request is still pending
    expect(row(el, 'Milk')).toBeUndefined()              // already out of the groups
    expect(el.textContent).toContain('In the trolley')
    expect(el.textContent).toContain('3 left to buy')
    expect(mocks.rpc.called('shopping.item')[0].item).toMatchObject({ id: '1', checked: true })
    await act(async () => answer({}))
  })

  it('puts the row back and shows the server message when the tick fails', async () => {
    mocks.rpc = rpcTable({ 'shopping.get': list, 'settings.get': { currency: 'GBP', meals: [] }, 'shopping.item': () => { throw new Error('List is locked') } })
    const { el } = await open()
    await click(row(el, 'Milk').querySelector('.nu-pl-shop-main'))
    await flush()
    expect(row(el, 'Milk').querySelector('[aria-checked]').getAttribute('aria-checked')).toBe('false')
    expect(useUI.getState().toastMsg).toBe('List is locked')
  })

  it('opens the trolley, shows what the pantry already covers and adds ticked items to the pantry', async () => {
    const { el } = await open({ covered: [{ foodId: 'f9', name: 'Pasta', have: 600, need: 300, unit: 'g' }], problems: [] })
    expect(el.textContent).toContain('Already in your pantry')
    expect(el.textContent).not.toContain('Pasta')
    await click(button(el, 'Already in your pantry'))
    expect(el.textContent).toContain('Pasta')
    await click(button(el, 'In the trolley'))
    expect(row(el, 'Eggs')).toBeTruthy()
    await click(button(el, 'Add ticked items to the pantry'))
    const sheet = await openSheetEl()
    await click(button(sheet, 'Freezer'))
    await click(button(sheet, 'Add to pantry'))
    expect(mocks.rpc.called('shopping.toPantry')[0]).toEqual({ listId: 'l1', itemIds: ['5'], location: 'freezer' })
    expect(buttons(el, 'Add ticked items')).toHaveLength(1)
  })

  it('adds an item by typing its name', async () => {
    const { type } = await import('../plan-test-utils.jsx')
    const { el } = await open()
    await type(el.querySelector('input[aria-label="Add an item"]'), 'Bananas')
    await click(button(el, 'Add'))
    expect(mocks.rpc.called('shopping.item')[0].item).toMatchObject({ listId: 'l1', name: 'Bananas' })
  })
})
