// @vitest-environment happy-dom
// The assistant: the confirmation list for every kind of answer (ok, ambiguous, unmatched,
// needs-quantity), instant logging with Undo, and the page without an AI.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
vi.mock('../components/FoodPicker.jsx', () => ({ pickFood: vi.fn(), default: () => null }))
import { rpc, rpcAi } from '../api.js'
import { pickFood } from '../components/FoodPicker.jsx'
import { useUI } from '../../store/useUI.js'
import { cleanup, click, fail, flush, mount, norm, routes, SETTINGS, SHAKE, OATS, T, text, type } from '../testkit.jsx'
import { ProposalList } from '../components/AiConfirm.jsx'
import Assistant from './Assistant.jsx'

const CHICKEN = { id: 'f9', name: 'Chicken breast', brand: '', basis: 'g', per100: { kcal: 165, protein: 31, carbs: 0, fat: 3.6, satFat: null, fibre: null, sugars: null, salt: null }, servings: [], packageSize: null, verified: true }
const PROPOSAL = [
  { said: '150 g of chicken', status: 'ok', item: { foodId: 'f9', quantity: 150, unit: 'g' }, name: 'Chicken breast', portionLabel: '150 g', totals: T(248, 46, 0, 5), candidates: [], verified: true },
  { said: 'some pasta', status: 'ambiguous', item: null, name: 'pasta', portionLabel: '', totals: null, candidates: [{ id: 'f2', name: 'Oats', brand: '' }, { id: 'f1', name: 'Protein shake', brand: 'Whey Co' }], verified: false },
  { said: 'a unicorn steak', status: 'unmatched', item: null, name: 'a unicorn steak', portionLabel: '', totals: null, candidates: [], verified: false },
  { said: 'my whey', status: 'needs-quantity', item: { foodId: 'f1' }, name: 'Protein shake', portionLabel: '', totals: null, candidates: [], verified: true },
]
const checks = host => [...host.querySelectorAll('[role=checkbox]')]

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'foods.get': ({ id }) => ({ f1: SHAKE, f2: OATS, f9: CHICKEN })[id], 'settings.get': SETTINGS, 'ai.status': { available: true, sends: 'Your sentence and a few matching food names.' },
    'diary.add': { groupId: 'g7', entries: [{ totals: T(248, 46, 0, 5) }], stock: { applied: [], proposed: [] } }, 'diary.delete': { deleted: 1, restored: 0 } })
  rpc.mockClear(); rpcAi.mockReset(); pickFood.mockReset()
})
afterEach(cleanup)

describe('what is sent to the AI', () => {
  it('says it in a sentence from the server, not by pointing at a file nobody can open', async () => {
    const host = mount(<Assistant />)
    await flush()
    expect(text(host)).toContain('Your sentence and a few matching food names. Photos of a meal give rough estimates only.')
    expect(text(host)).not.toContain('PRIVACY.md')
  })
})

describe('the confirmation list for a logged sentence', () => {
  it('ticks the matched item with the server totals; the rest wait for a decision', async () => {
    const onConfirm = vi.fn()
    const host = mount(<ProposalList proposal={PROPOSAL} onConfirm={onConfirm} />)
    await flush()
    const boxes = checks(host)
    expect(boxes.map(b => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false', 'true'])   // "my whey" knows its food
    expect(text(host)).toContain('248 kcal')   // the server's totals, not ours
    expect(text(host)).toContain('Which one?')
    expect(text(host)).toContain('Not found')
    expect(text(host)).toContain('Create this food')
    // an undecided item cannot be ticked
    await click(host, 'Include "some pasta"')
    expect(checks(host)[1].getAttribute('aria-checked')).toBe('false')
  })

  it('lets the person choose among candidates and set the amount, then logs everything ticked', async () => {
    const onConfirm = vi.fn()
    const host = mount(<ProposalList proposal={PROPOSAL} onConfirm={onConfirm} />)
    await flush()
    await click(host, 'Oats')   // the candidate for "some pasta"
    expect(checks(host)[1].getAttribute('aria-checked')).toBe('true')
    expect(text(host)).toContain('370 kcal')   // 100 g of oats, worked out here by the shared core
    await click(host, /^Log 3 items/)
    expect(onConfirm).toHaveBeenCalledWith([
      { foodId: 'f9', quantity: 150, unit: 'g' },
      { foodId: 'f2', quantity: 100, unit: 'g' },
      { foodId: 'f1', quantity: 1, unit: 'serving', servingId: 's1' },
    ])
  })

  it('an unmatched item can be searched for in the saved foods', async () => {
    pickFood.mockResolvedValue(CHICKEN)
    const onConfirm = vi.fn()
    const host = mount(<ProposalList proposal={[PROPOSAL[2]]} onConfirm={onConfirm} />)
    await flush()
    await click(host, 'Search my foods')
    await flush()
    expect(pickFood).toHaveBeenCalled()
    await click(host, /^Log 1 item/)
    expect(onConfirm).toHaveBeenCalledWith([{ foodId: 'f9', quantity: 100, unit: 'g' }])
  })

  it('unticking an item leaves it out', async () => {
    const onConfirm = vi.fn()
    const host = mount(<ProposalList proposal={[PROPOSAL[0], PROPOSAL[3]]} onConfirm={onConfirm} />)
    await flush()
    await click(host, 'Include "my whey"')
    await click(host, /^Log 1 item/)
    expect(onConfirm).toHaveBeenCalledWith([{ foodId: 'f9', quantity: 150, unit: 'g' }])
  })
})

describe('the assistant page', () => {
  it('asks the AI, shows the list, and confirm sends the ticked items to diary.add', async () => {
    rpcAi.mockResolvedValue({ proposal: [PROPOSAL[0]], meal: 'lunch', question: 'Was it grilled?', repeat: null, instant: false })
    const host = mount(<Assistant />)
    await flush()
    await type(host.querySelector('textarea'), 'I had 150 g of chicken')
    await click(host, 'Work it out')
    await flush()
    expect(rpcAi.mock.calls[0][0]).toBe('ai.log')
    expect(rpcAi.mock.calls[0][1].text).toBe('I had 150 g of chicken')
    expect(text(host)).toContain('Was it grilled?')
    await click(host, /^Log 1 item/)
    const call = rpc.mock.calls.find(c => c[0] === 'diary.add')[1]
    expect(call.items).toEqual([{ foodId: 'f9', quantity: 150, unit: 'g' }])
    expect(call.meal).toBe('lunch')
    expect(call.source).toBe('ai')
  })

  it('instant answers are logged at once with an Undo', async () => {
    rpcAi.mockResolvedValue({ proposal: [PROPOSAL[0]], meal: 'lunch', question: null, repeat: null, instant: true })
    const host = mount(<Assistant />)
    await flush()
    await type(host.querySelector('textarea'), 'chicken')
    await click(host, 'Work it out')
    await flush()
    expect(rpc.mock.calls.filter(c => c[0] === 'diary.add')).toHaveLength(1)
    expect(norm(useUI.getState().toastMsg)).toContain('Logged')
    await useUI.getState().toastAction.run()
    expect(rpc).toHaveBeenCalledWith('diary.delete', { groupId: 'g7' })
  })

  it('a photo of a meal is labelled as an estimate and logged as such', async () => {
    const photoMod = await import('../util.js')
    vi.spyOn(photoMod, 'compressPhoto').mockResolvedValue('data:image/jpeg;base64,AA')
    rpcAi.mockResolvedValue({ items: [{ name: 'Plate of pasta', grams: 300, per100: { kcal: 150, protein: 5, carbs: 30, fat: 1, satFat: null, fibre: null, sugars: null, salt: null }, confidence: 0.4 }], caveat: 'Portions are guesses.', estimated: true })
    const host = mount(<Assistant />)
    await flush()
    const input = host.querySelector('input[type=file]')
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'meal.jpg', { type: 'image/jpeg' })], configurable: true })
    const { act } = await import('react')
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await flush()
    expect(rpcAi.mock.calls[0][0]).toBe('ai.meal')
    expect(text(host)).toContain('Portions are guesses.')
    expect(text(host)).toContain('Estimate')
    expect(text(host)).toContain('450 kcal')
    expect(text(host)).toContain('not sure')
    await click(host, /^Log 1 estimated item/)
    expect(rpc.mock.calls.find(c => c[0] === 'diary.add')[1].items[0]).toEqual({ estimate: { name: 'Plate of pasta', grams: 300, per100: expect.objectContaining({ kcal: 150 }) } })
    vi.restoreAllMocks()
  })

  it('without an AI it says an admin can enable it and keeps the manual paths', async () => {
    routes(rpc, { 'settings.get': SETTINGS, 'ai.status': { available: false } })
    const host = mount(<Assistant />)
    await flush()
    expect(text(host)).toContain('Admin, AI Coach')
    expect(text(host)).toContain('Quick add')
    expect(host.querySelector('textarea')).toBeNull()
  })

  it('shows the server message when the AI fails', async () => {
    rpcAi.mockRejectedValue(fail('The AI took too long. Try again.', 'ai-failed'))
    const host = mount(<Assistant />)
    await flush()
    await type(host.querySelector('textarea'), 'something')
    await click(host, 'Work it out')
    await flush()
    expect(host.querySelector('[role=alert]').textContent).toContain('The AI took too long')
  })
})
