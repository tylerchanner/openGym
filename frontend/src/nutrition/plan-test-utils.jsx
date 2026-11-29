// Helpers for the planning screens' tests (no testing-library here: react-dom and act, the way
// upstream's view tests do it).
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { useUI } from '../store/useUI.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const roots = []
function Where({ onLocation }) { onLocation(useLocation()); return null }

/** Renders `element` at `path` ("/food/recipes/r1") under a route pattern. Returns { el, location }. */
export async function mount(element, { path = '/', pattern = '*' } = {}) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  const box = { location: null }
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[path]}><Where onLocation={l => { box.location = l }} />
      <Routes><Route path={pattern} element={element} /></Routes></MemoryRouter>)
  })
  roots.push({ root, el })
  await flush()
  return { el, box }
}

/** Mounts the newest open sheet as its own tree and returns its element. */
export async function openSheetEl(index = -1) {
  const sheets = useUI.getState().sheets
  const sheet = sheets.at(index)
  if (!sheet) throw new Error('no sheet is open')
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => { root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))) })
  roots.push({ root, el })
  await flush()
  return el
}

export async function flush(times = 4) {
  for (let i = 0; i < times; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) })
}

export async function cleanup() {
  for (const { root, el } of roots.splice(0)) { await act(async () => root.unmount()); el.remove() }
  useUI.setState({ sheets: [], toastMsg: '', toastAction: null })
}

export const buttons = (root, text) => [...root.querySelectorAll('button')].filter(b => (b.textContent || '').includes(text) || (b.getAttribute('aria-label') || '').includes(text))
export const button = (root, text) => {
  const b = buttons(root, text)[0]
  if (!b) throw new Error('no button "' + text + '" in: ' + root.textContent.slice(0, 300))
  return b
}
export const click = async el => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) }); await flush(2) }

/** Types into a React-controlled input the way the browser does. */
export async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** An rpc mock answering from a table of op -> value or function(args). Records calls. */
export function rpcTable(table) {
  const calls = []
  const fn = async (op, args = {}) => {
    calls.push([op, args])
    if (!(op in table)) throw new Error('unexpected op ' + op)
    const v = table[op]
    return typeof v === 'function' ? v(args) : v
  }
  fn.calls = calls
  fn.called = op => calls.filter(c => c[0] === op).map(c => c[1])
  return fn
}
