// @vitest-environment happy-dom
// Editing a diary line: change the amount (sent only when changed), move it, delete it or its group.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
import { rpc } from '../api.js'
import { useUI } from '../../store/useUI.js'
import { cleanup, click, flush, MEALS, routes, SHAKE, T, text, topSheet } from '../testkit.jsx'
import { choiceOf, openEntryEdit } from './EntryEdit.jsx'

const ENTRY = { id: 'e1', date: '2026-11-29', meal: 'snacks', groupId: 'g1', foodId: 'f1', name: 'Protein shake', brand: 'Whey Co', quantity: 1, unit: 'serving', servingId: 's1', amount: 30, portionLabel: '1 scoop', per100: SHAKE.per100, totals: T(120, 24, 2.4, 1.8), estimated: false }
const open = async (entry = ENTRY, groupCount = 1) => { openEntryEdit(entry, { meals: MEALS, groupCount }); const s = topSheet(); await flush(); return s }

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'foods.get': SHAKE, 'diary.update': a => ({ ...ENTRY, ...a }), 'diary.delete': { deleted: 1, restored: 0 } })
  rpc.mockClear()
})
afterEach(cleanup)

describe('EntryEdit', () => {
  it('recognises the serving an entry was logged with', () => {
    expect(choiceOf(ENTRY, SHAKE)).toEqual({ key: 's:s1', qty: 1 })
    expect(choiceOf({ ...ENTRY, unit: 'g', quantity: 45, servingId: null, portionLabel: '45 g' }, SHAKE)).toEqual({ key: 'base', qty: 45 })
    // by id, not by the label: "big scoop" contains "scoop"
    const two = { ...SHAKE, servings: [{ id: 's1', name: 'scoop', amount: 30, variable: false }, { id: 's2', name: 'big scoop', amount: 45, variable: false }] }
    expect(choiceOf({ ...ENTRY, servingId: 's2', portionLabel: '1 big scoop' }, two)).toEqual({ key: 's:s2', qty: 1 })
  })

  it('changing the amount sends the new quantity, unit and serving; the server recomputes the totals', async () => {
    const sheet = await open()
    await click(sheet, 'Increase amount of Protein shake')
    expect(text(sheet)).toContain('180 kcal')
    await click(sheet, 'Save')
    expect(rpc).toHaveBeenCalledWith('diary.update', { id: 'e1', quantity: 1.5, unit: 'serving', servingId: 's1' })
  })

  it('moving to another meal sends only the meal', async () => {
    const sheet = await open()
    await click(sheet, 'Meal: Snacks')
    await click(topSheet(), 'Dinner')
    await click(sheet, 'Save')
    expect(rpc).toHaveBeenCalledWith('diary.update', { id: 'e1', meal: 'dinner' })
  })

  it('deleting a group asks first and offers deleting all of it', async () => {
    const sheet = await open(ENTRY, 3)
    expect(text(sheet)).toContain('Delete all 3 logged together')
    await click(sheet, 'Delete all 3 logged together')
    const confirm = topSheet()
    expect(text(confirm)).toContain('Delete all 3 items?')
    await click(confirm, 'Delete')
    await flush()
    expect(rpc).toHaveBeenCalledWith('diary.delete', { groupId: 'g1' })
  })

  it('a single item deletes by its id', async () => {
    const sheet = await open()
    expect(text(sheet)).not.toContain('logged together')
    await click(sheet, 'Delete this item')
    await click(topSheet(), 'Delete')
    await flush()
    expect(rpc).toHaveBeenCalledWith('diary.delete', { id: 'e1' })
  })

  it('a quick entry has no food behind it: only meal and day can change', async () => {
    const sheet = await open({ ...ENTRY, foodId: null, per100: null, name: 'Flapjack' })
    expect(text(sheet)).toContain('cannot be changed')
    expect(sheet.querySelector('.stp')).toBeNull()
  })

  it('marks an estimate as an estimate', async () => {
    const sheet = await open({ ...ENTRY, estimated: true })
    expect(text(sheet)).toContain('This is an estimate')
  })
})
