// Pick a saved food: a search sheet over foods.search. pickFood() resolves to the food, or null
// when the sheet is closed without a choice. Used wherever a food is chosen (recipe ingredients,
// pantry, plan, shopping), so every screen searches the same way.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { SearchField } from '../../components/ui.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import Macros from './Macros.jsx'

export function pickFood({ title } = {}) {
  return new Promise(resolve => {
    let done = false
    const finish = v => { if (!done) { done = true; resolve(v) } }
    const sheet = useUI.getState().openSheet(close => <FoodPicker title={title}
      onPick={f => { finish(f); close() }} onClose={() => { finish(null); close() }} />)
    // A sheet closed by swiping or Back never calls onPick: resolve null once it is gone.
    const unsub = useUI.subscribe(s => { if (!s.sheets.some(x => x.id === sheet.id)) { unsub(); finish(null) } })
  })
}

export default function FoodPicker({ title, onPick, onClose }) {
  const [q, setQ] = useState('')
  const [list, setList] = useState(null)
  const [error, setError] = useState(null)
  const seq = useRef(0)
  useEffect(() => {
    const n = ++seq.current
    const tm = setTimeout(() => {
      rpc('foods.search', { q, limit: 40 }).then(r => { if (n === seq.current) { setList(r || []); setError(null) } })
        .catch(e => { if (n === seq.current) setError(e.message) })
    }, q ? 180 : 0)
    return () => clearTimeout(tm)
  }, [q])
  return <div className="sheet-body nu-picker">
    <div className="sheet-title">{title || nt('Choose a food')}</div>
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder={nt('Search your foods')} aria-label={nt('Search your foods')} autoFocus />
    {error && <div className="nu-error" role="alert">{error}</div>}
    {list && !list.length && <div className="muted small" style={{ padding: '16px 4px' }}>{q ? nt('No saved food matches "{0}".', q) : nt('No foods saved yet.')}</div>}
    <ul className="nu-list" aria-busy={!list}>
      {(list || []).map(f => <li key={f.id}>
        <button className="nu-row" onClick={() => onPick(f)}>
          <span className="nu-row-main"><span className="nu-row-title">{f.name}</span>
            {f.brand && <span className="muted small"> {f.brand}</span>}</span>
          <span className="muted small">{nt('per 100 {0}', f.basis || 'g')}: <Macros totals={f.per100} /></span>
        </button>
      </li>)}
    </ul>
    {onClose && <button className="btn plain" onClick={onClose}>{nt('Cancel')}</button>}
  </div>
}
