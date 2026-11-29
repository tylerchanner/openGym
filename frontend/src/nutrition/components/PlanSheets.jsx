// Two small sheets the planning screens share: a yes/no question and a list of actions.
// (Upstream's confirmSheet and menuSheet live in sheets.jsx, which pulls in most of the app.)
import { useUI } from '../../store/useUI.js'
import { nt } from '../i18n.js'

/** Resolves true when confirmed, false when cancelled or dismissed. */
export function planConfirm({ title, message, confirmText, danger = false }) {
  return new Promise(resolve => {
    let done = false
    const finish = v => { if (!done) { done = true; resolve(v) } }
    const sheet = useUI.getState().openSheet(close => <div className="nu-pl-sheet" style={{ textAlign: 'center' }}>
      {title && <h3>{title}</h3>}
      {message && <p className="muted">{message}</p>}
      <button className={'btn ' + (danger ? 'danger' : 'primary')} onClick={() => { finish(true); close() }}>{confirmText || nt('Confirm')}</button>
      <button className="btn plain dim" onClick={() => { finish(false); close() }}>{nt('Cancel')}</button>
    </div>, { kind: 'center' })
    const unsub = useUI.subscribe(s => { if (!s.sheets.some(x => x.id === sheet.id)) { unsub(); finish(false) } })
  })
}

/** items: [{ label, sub?, danger?, disabled?, onClick }]. Each closes the sheet, then runs. */
export function openMenu({ title, items }) {
  useUI.getState().openSheet(close => <div className="nu-pl-sheet">
    {title && <h3>{title}</h3>}
    <ul className="nu-pl-plain nu-pl-menu">
      {items.filter(Boolean).map((it, i) => <li key={i}>
        <button className={'nu-pl-menu-item' + (it.danger ? ' danger' : '')} disabled={it.disabled} onClick={() => { close(); it.onClick() }}>
          <span>{it.label}</span>{it.sub && <span className="muted small">{it.sub}</span>}
        </button>
      </li>)}
    </ul>
    <button className="btn plain dim" onClick={close}>{nt('Close')}</button>
  </div>)
}
