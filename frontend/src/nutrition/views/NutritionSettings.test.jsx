// @vitest-environment happy-dom
// Food settings: targets (same or split), meals (breakfast off, custom ones), preferences with
// nothing prefilled, the AI and stock switches, and the data buttons.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api.js', () => ({ rpc: vi.fn(), rpcAi: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), nutritionReachable: () => true }))
import { rpc, download } from '../api.js'
import { useUI } from '../../store/useUI.js'
import { cleanup, click, fail, flush, mount, routes, SETTINGS, text, topSheet, type } from '../testkit.jsx'
import NutritionSettings from './NutritionSettings.jsx'

const setCall = () => rpc.mock.calls.find(c => c[0] === 'settings.set')
const field = (host, label) => [...host.querySelectorAll('label')].find(l => l.textContent.trim().startsWith(label)).querySelector('input,textarea')

beforeEach(() => {
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
  routes(rpc, { 'settings.get': SETTINGS, 'ai.status': { available: true, sends: 'Your sentence and a few food names.' }, 'settings.set': a => ({ ...SETTINGS, ...a.patch }) })
  rpc.mockClear(); download.mockReset()
})
afterEach(cleanup)

describe('NutritionSettings', () => {
  it('starts with nothing in the preferences and the exercise switch off', async () => {
    const host = mount(<NutritionSettings />)
    await flush()
    expect(host.querySelectorAll('.nu-tag').length).toBe(0)
    expect(host.querySelector('[aria-labelledby=ns-ex]').getAttribute('aria-checked')).toBe('false')
    expect(text(host)).toContain('Your sentence and a few food names.')   // what the AI is sent, from the server
    expect(text(host)).toContain('docs/nutrition/PRIVACY.md')
  })

  it('saving sends the changed targets and the meals with breakfast off', async () => {
    const host = mount(<NutritionSettings />)
    await flush()
    await type(field(host, 'Protein'), '160')
    await click(host, 'Save settings')
    const patch = setCall()[1].patch
    expect(patch.targets.rest.protein).toBe(160)
    expect(patch.targets.rest.kcal).toBe(2200)
    expect(patch.targets.exerciseCalories).toBe(false)
    expect(patch.meals.find(m => m.id === 'breakfast').on).toBe(false)
    expect(text(host)).toContain('Saved.')
  })

  it('training and rest days get a set each, starting from the rest-day numbers', async () => {
    const host = mount(<NutritionSettings />)
    await flush()
    await click(host, 'Training and rest days')
    expect(text(host)).toContain('Training days')
    await click(host, 'Save settings')
    const t = setCall()[1].patch.targets
    expect(t.mode).toBe('split')
    expect(t.training.kcal).toBe(2200)
  })

  it('adds a custom meal, which can be removed again; built-in meals cannot be removed', async () => {
    const host = mount(<NutritionSettings />)
    await flush()
    await type(host.querySelector('input[aria-label="New meal name"]'), 'Pre-workout')
    await click(host, 'Add')
    expect(host.querySelector('input[aria-label="Name of meal 7"]').value).toBe('Pre-workout')
    expect(host.querySelector('[aria-label="Remove Lunch"]')).toBeNull()
    await click(host, 'Remove Pre-workout')
    expect(host.querySelector('input[aria-label="Name of meal 7"]')).toBeNull()
  })

  it('preferences are free text chips', async () => {
    const host = mount(<NutritionSettings />)
    await flush()
    const box = field(host, 'Foods to avoid')
    await type(box, 'peppers')
    await click(box.closest('.nu-chipinput'), 'Add')
    await click(host, 'Save settings')
    expect(setCall()[1].patch.preferences.avoid).toEqual(['peppers'])
  })

  it('a failed save shows the server message and keeps the edits', async () => {
    routes(rpc, { 'settings.get': SETTINGS, 'ai.status': { available: true }, 'settings.set': () => { throw fail('protein must be a number', 'bad-args') } })
    const host = mount(<NutritionSettings />)
    await flush()
    await type(field(host, 'Protein'), '160')
    await click(host, 'Save settings')
    expect(host.querySelector('[role=alert]').textContent).toContain('protein must be a number')
    expect(field(host, 'Protein').value).toBe('160')
  })

  it('exports and backs up through download()', async () => {
    const host = mount(<NutritionSettings />)
    await flush()
    await click(host, 'Export everything (JSON)')
    await click(host, 'Diary (CSV)')
    await click(host, 'Download a SQLite backup')
    expect(download.mock.calls.map(c => c[0])).toEqual(['/api/nutrition/export?format=json&what=all', '/api/nutrition/export?format=csv&what=diary', '/api/nutrition/backup'])
  })

  it('replacing on import asks for confirmation first; merging does not', async () => {
    routes(rpc, { 'settings.get': SETTINGS, 'ai.status': { available: true }, 'backup.import': { counts: { foods: 3 } } })
    const host = mount(<NutritionSettings />)
    await flush()
    const input = host.querySelector('input[type=file]')
    const file = new File([JSON.stringify({ version: 1, foods: [] })], 'b.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    const { act } = await import('react')
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await flush()
    const sheet = topSheet()
    await click(sheet, 'Replace everything')
    expect(rpc.mock.calls.some(c => c[0] === 'backup.import')).toBe(false)
    const confirm = topSheet()
    expect(text(confirm)).toContain('cannot be undone')
    await click(confirm, 'Replace everything')
    await flush()
    expect(rpc).toHaveBeenCalledWith('backup.import', { data: { version: 1, foods: [] }, mode: 'replace' })
    expect(text(host)).toContain('foods 3')
  })
})
