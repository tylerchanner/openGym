// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { rpc } from '../api.js'
import FoodPicker from './FoodPicker.jsx'
import { mount, cleanup, later, type, SHAKE } from '../testkit.jsx'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))

afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('FoodPicker', () => {
  it('searches with the typed text (the search field hands over an event, not the text)', async () => {
    rpc.mockResolvedValue([SHAKE])
    const onPick = vi.fn()
    const host = mount(<FoodPicker onPick={onPick} />)
    await later(10)
    await type(host.querySelector('input'), 'shake')
    await later(250)
    expect(rpc).toHaveBeenLastCalledWith('foods.search', { q: 'shake', limit: 40 })
    expect(host.querySelector('input').value).toBe('shake')
    host.querySelector('.nu-row').click()
    expect(onPick).toHaveBeenCalledWith(SHAKE)
  })
})
