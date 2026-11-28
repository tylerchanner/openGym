// Placeholder: "What should I eat?", replaced by the suggestions sheet (suggest op).
import { useUI } from '../../store/useUI.js'
import { nt } from '../i18n.js'

/** Opens the suggestions sheet for a day. `dayType` is 'training' or 'rest' (day-type.js). */
export function openSuggest({ date, dayType } = {}) {
  useUI.getState().openSheet(close => <div className="sheet-body"><div className="sheet-title">{nt('What should I eat?')}</div>
    <button className="btn" onClick={close}>{nt('Close')}</button></div>)
}
