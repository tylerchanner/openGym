// Small pieces the planning screens (recipes, pantry, plan, shopping, insights, suggestions)
// share: loading a server answer, showing its error, dates, money and a few labels.
import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { rpc } from './api.js'
import { nt } from './i18n.js'
import './nutrition-plan.css'

import { fmtDate, todayISO } from '../lib/format.js'
export { todayISO }

/** A date a person reads ("Sun, 20 Dec"), with the year when it is not this one. Never the raw 2026-12-20. */
export const showDate = iso => fmtDate(iso, true, String(iso).slice(0, 4) !== todayISO().slice(0, 4))

/** The server's own sentence, or a plain fallback. */
export const errText = e => (e && e.message) || nt('Something went wrong. Try again.')
export const notify = (msg, opts) => useUI.getState().toast(msg, opts)
export const fail = e => notify(errText(e))

/** Loads `op` and keeps the answer. `reload()` fetches again; `setData` patches it in place. */
export function useRpcData(op, args, { skip = false } = {}) {
  const [st, set] = useState({ data: null, error: null, loading: !skip })
  const seq = useRef(0)
  const key = JSON.stringify(args ?? null)
  const load = useCallback(() => {
    const n = ++seq.current
    set(s => ({ ...s, loading: true, error: null }))
    return rpc(op, args || {}).then(
      d => { if (n === seq.current) set({ data: d, error: null, loading: false }); return d },
      e => { if (n === seq.current) set(s => ({ ...s, error: errText(e), loading: false })) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [op, key])
  useEffect(() => { if (!skip) load() }, [load, skip])
  const setData = useCallback(d => set(s => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })), [])
  return { ...st, reload: load, setData }
}

/** Runs `fn`; a rejection becomes a toast with the server's message. Resolves to the result or undefined. */
export async function attempt(fn) {
  try { return await fn() } catch (e) { fail(e); return undefined }
}

export function ErrorLine({ error, onRetry }) {
  if (!error) return null
  return <div className="nu-pl-error" role="alert">
    <span>{error}</span>
    {onRetry && <button className="btn sm" onClick={onRetry}>{nt('Try again')}</button>}
  </div>
}

export function Loading({ what }) {
  return <div className="nu-pl-loading muted small" role="status" aria-live="polite">{what || nt('Loading...')}</div>
}

export function Empty({ children }) {
  return <div className="nu-pl-empty muted">{children}</div>
}

/** A titled block of the planning screens. */
export function Block({ title, count, aside, children, className = '' }) {
  return <section className={'nu-pl-block ' + className}>
    {(title || aside) && <div className="nu-pl-block-h">
      <h2>{title}{count != null && <span className="muted"> {count}</span>}</h2>
      {aside}
    </div>}
    {children}
  </section>
}

// ---- dates (local YYYY-MM-DD, noon arithmetic so a clock change never moves a day) ----------
const pad = n => String(n).padStart(2, '0')
export const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d) }
/** The Monday of the week `iso` falls in. */
export const mondayOf = iso => { const d = new Date(iso + 'T12:00:00'); return addDays(iso, -((d.getDay() + 6) % 7)) }
export const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000)
export const dateRange = (from, to) => Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, i) => addDays(from, i))

// ---- numbers and labels ---------------------------------------------------------------------
export const fmt = (v, d = 0) => (v == null || Number.isNaN(+v) ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString())
export function money(v, currency = 'GBP') {
  if (v == null) return '–'
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(v) } catch { return currency + ' ' + v.toFixed(2) }
}
export const LOCATIONS = ['fridge', 'freezer', 'cupboard', 'supplements', 'other']
export const locationLabel = l => ({ fridge: nt('Fridge'), freezer: nt('Freezer'), cupboard: nt('Cupboard'), supplements: nt('Supplements'), other: nt('Other') }[l] || l)
export const STATE_LABEL = () => ({ ok: nt('In stock'), low: nt('Running low'), out: nt('Out') })

/** Units a food can be counted in: its own g or ml, kg or l, and serving or package when it has them. */
export function unitsFor(food, { kg = true } = {}) {
  const basis = food?.basis === 'ml' ? 'ml' : 'g'
  const out = [basis]
  if (kg) out.push(basis === 'ml' ? 'l' : 'kg')
  if (food?.servings?.length) out.push('serving')
  if (food?.packageSize) out.push('package')
  return out
}
export const unitLabel = u => ({ serving: nt('serving'), package: nt('package') }[u] || u)
export const unitOptions = units => units.map(u => ({ value: u, label: unitLabel(u) }))

/** "250 g", "2 packages". The unit is dropped for a bare count. */
export const qtyText = (q, u) => (q == null ? '' : fmt(q, 2) + (u ? ' ' + unitLabel(u) : ''))

/** Whole days from today until `iso` (negative when past), or null. */
export const daysUntil = (iso, today) => (iso ? daysBetween(today, iso) : null)

/** A short phrase and a tone for an expiry date. */
export function expiryInfo(iso, today) {
  const n = daysUntil(iso, today)
  if (n == null) return null
  if (n < 0) return { text: nt('Expired {0}', showDate(iso)), tone: 'bad' }
  if (n === 0) return { text: nt('Expires today'), tone: 'warn' }
  if (n === 1) return { text: nt('Expires tomorrow'), tone: 'warn' }
  if (n <= 3) return { text: nt('Expires in {0} days', n), tone: 'warn' }
  return { text: nt('Use by {0}', showDate(iso)), tone: '' }
}

/** The meal a log most likely belongs to at this hour, among the profile's enabled meals. */
export function defaultMeal(meals, hour = new Date().getHours()) {
  const on = (meals || []).filter(m => m.on !== false)
  const want = hour < 11 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 21 ? 'dinner' : 'snacks'
  return (on.find(m => m.id === want) || on[0] || { id: want }).id
}
export const DEFAULT_MEALS = [
  { id: 'breakfast', name: 'Breakfast', on: true }, { id: 'lunch', name: 'Lunch', on: true },
  { id: 'dinner', name: 'Dinner', on: true }, { id: 'snacks', name: 'Snacks', on: true },
]
export const mealName = (meals, id) => (meals || DEFAULT_MEALS).find(m => m.id === id)?.name || id

/** Settings once, with the meals that are switched on (or the usual four). */
export function useSettings() {
  const r = useRpcData('settings.get', {})
  const s = r.data
  const meals = (s?.meals || DEFAULT_MEALS).filter(m => m.on !== false)
  return { ...r, settings: s, meals, currency: s?.currency || 'GBP' }
}

/** Opens a hash route from somewhere outside the router (a sheet). */
export const goto = path => { window.location.hash = '#/food' + (path ? '/' + path : '') }

/**
 * A labelled control. A plain label wraps text inputs, so tapping the words focuses the field, and a
 * single input is also named by aria-labelledby (the name does not depend on the wrapping).
 */
export function Field({ label, hint, group = false, children, className = '' }) {
  const id = useId()
  const named = !group && isValidElement(children) && !children.props['aria-label'] && !children.props['aria-labelledby']
  const body = <>
    <span className="nu-pl-label" id={id}>{label}</span>
    {named ? cloneElement(children, { 'aria-labelledby': id }) : children}
    {hint && <span className="muted small">{hint}</span>}
  </>
  return group
    ? <div className={'nu-pl-field ' + className} role="group" aria-label={label}>{body}</div>
    : <label className={'nu-pl-field ' + className}>{body}</label>
}
