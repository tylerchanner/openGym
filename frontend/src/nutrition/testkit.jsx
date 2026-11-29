// Shared helpers for the Food tests: mount a component (with a router), click by name, type,
// let promises settle, and show the top sheet the way Modals would. Not a test file itself.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { bindUI } from '../components/ui.jsx'

bindUI(useUI)

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mounted = []

export function mount(el, { route = '/' } = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(<MemoryRouter initialEntries={[route]}>{el}</MemoryRouter>))
  return host
}
export const cleanup = () => { act(() => { mounted.splice(0).forEach(m => { m.root.unmount(); m.host.remove() }) }); document.body.innerHTML = '' }

/** Let pending promises and effects settle. */
export const flush = async (n = 4) => { for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); await new Promise(r => setTimeout(r, 0)) }) }
export const later = async ms => { await act(async () => { await new Promise(r => setTimeout(r, ms)) }) }

export const topSheet = () => {
  const s = useUI.getState().sheets.at(-1)
  return s ? mount(s.render(() => useUI.getState().closeSheet(s.id))) : null
}
export const norm = s => String(s || '').replace(/\s+/g, ' ').trim()
export const buttons = host => [...host.querySelectorAll('button')]
/** A button by its visible text or aria-label (exact, or a RegExp). */
export const btn = (host, name) => {
  const hit = b => { const t = norm(b.textContent), by = b.getAttribute('aria-labelledby'), a = b.getAttribute('aria-label') || norm(by && document.getElementById(by)?.textContent); return name instanceof RegExp ? name.test(t) || name.test(a) : t === name || a === name }
  const b = buttons(host).find(hit)
  if (!b) throw new Error('no button "' + name + '" in: ' + buttons(host).map(x => norm(x.textContent) || x.getAttribute('aria-label')).join(' | '))
  return b
}
export const click = async (host, name) => { await act(async () => { btn(host, name).click() }); await flush(2) }
export const type = async (input, value) => {
  await act(async () => {
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
export const text = host => norm(host.textContent)

/** rpc mock: handlers by op name; an op without one rejects loudly. */
export function routes(rpc, handlers) {
  rpc.mockImplementation((op, args) => {
    const h = handlers[op]
    if (!h) return Promise.reject(new Error('unmocked op ' + op))
    try { return Promise.resolve(typeof h === 'function' ? h(args) : h) } catch (e) { return Promise.reject(e) }
  })
}
export const fail = (message, code) => Object.assign(new Error(message), { code })

export const MEALS = [
  { id: 'breakfast', name: 'Breakfast', on: false }, { id: 'lunch', name: 'Lunch', on: true }, { id: 'dinner', name: 'Dinner', on: true },
  { id: 'snacks', name: 'Snacks', on: true }, { id: 'drinks', name: 'Drinks', on: true }, { id: 'supplements', name: 'Supplements', on: true },
]
export const SETTINGS = { targets: { mode: 'same', rest: { kcal: 2200, protein: 150, carbs: 250, fat: 70, fibre: 30 }, training: {}, exerciseCalories: false },
  meals: MEALS, preferences: { goals: [], likes: [], dislikes: [], avoid: [], notes: '', mealsPerDay: null, highProtein: false },
  ai: { instantLog: false, keepPhotos: false }, stock: { mode: 'off' }, currency: 'GBP' }
export const SHAKE = { id: 'f1', name: 'Protein shake', brand: 'Whey Co', basis: 'g', per100: { kcal: 400, protein: 80, carbs: 8, fat: 6, satFat: null, fibre: null, sugars: null, salt: null },
  servings: [{ id: 's1', name: 'scoop', amount: 30, variable: false }], packageSize: null, favourite: true, verified: true }
export const OATS = { id: 'f2', name: 'Oats', brand: '', basis: 'g', per100: { kcal: 370, protein: 12, carbs: 60, fat: 7, satFat: null, fibre: 10, sugars: null, salt: null }, servings: [], packageSize: 1000, verified: true }
export const T = (kcal, protein = 0, carbs = 0, fat = 0) => ({ kcal, protein, carbs, fat, satFat: null, fibre: null, sugars: null, salt: null, incomplete: [] })
