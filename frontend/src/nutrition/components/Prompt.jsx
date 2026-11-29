// A one-line question in a sheet (a template's name). Resolves to the text, or null if dismissed.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { TextField } from '../../components/ui.jsx'
import { nt } from '../i18n.js'

export function promptText({ title, label, initial = '', confirm }) {
  return new Promise(resolve => {
    let done = false
    const finish = v => { if (!done) { done = true; resolve(v) } }
    const sheet = useUI.getState().openSheet(close => <PromptSheet title={title} label={label} initial={initial} confirm={confirm}
      onDone={v => { finish(v); close() }} />)
    const unsub = useUI.subscribe(s => { if (!s.sheets.some(x => x.id === sheet.id)) { unsub(); finish(null) } })
  })
}

function PromptSheet({ title, label, initial, confirm, onDone }) {
  const [v, setV] = useState(initial)
  return <form className="sheet-body kb-lift" onSubmit={e => { e.preventDefault(); if (v.trim()) onDone(v.trim()) }}>
    <div className="sheet-title">{title}</div>
    <label className="nu-label">{label}<TextField value={v} onChange={e => setV(e.target.value)} autoFocus maxLength={80} /></label>
    <button type="submit" className="btn primary" disabled={!v.trim()}>{confirm || nt('Save')}</button>
    <button type="button" className="btn plain" onClick={() => onDone(null)}>{nt('Cancel')}</button>
  </form>
}
