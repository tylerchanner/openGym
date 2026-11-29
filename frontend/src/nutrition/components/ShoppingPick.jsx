// "Which list?": choose one of your shopping lists or start a new one. Resolves to the list's id,
// or null when the sheet is closed.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { TextField } from '../../components/ui.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { ErrorLine, errText, useRpcData } from '../plan-kit.jsx'

function PickSheet({ title, onDone, shut }) {
  const lists = useRpcData('shopping.lists', {})
  const [name, setName] = useState('')
  const [error, setError] = useState(null)
  const choose = id => { onDone(id); shut() }
  const create = async () => {
    setError(null)
    try { choose((await rpc('shopping.save', { list: { name: name.trim() || nt('Shopping'), reusable: false } })).id) } catch (e) { setError(errText(e)) }
  }
  return <div className="nu-pl-sheet">
    <h3>{title || nt('Which list?')}</h3>
    <ErrorLine error={lists.error} onRetry={lists.reload} />
    <ul className="nu-pl-plain">
      {(lists.data || []).map(l => <li key={l.id}><button className="nu-pl-menu-item" onClick={() => choose(l.id)}>{l.name}</button></li>)}
    </ul>
    <div className="nu-pl-inline">
      <TextField value={name} placeholder={nt('A new list')} aria-label={nt('Name of a new list')} onChange={e => setName(e.target.value)} />
      <button className="btn sm primary" onClick={create}>{nt('Start')}</button>
    </div>
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <button className="btn plain" onClick={() => { onDone(null); shut() }}>{nt('Cancel')}</button>
  </div>
}

export function pickShoppingList({ title } = {}) {
  return new Promise(resolve => {
    let done = false
    const finish = v => { if (!done) { done = true; resolve(v) } }
    const sheet = useUI.getState().openSheet(shut => <PickSheet title={title} onDone={finish} shut={shut} />)
    const unsub = useUI.subscribe(s => { if (!s.sheets.some(x => x.id === sheet.id)) { unsub(); finish(null) } })
  })
}
