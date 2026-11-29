// "What should I eat?" sheet: opened from the Today screen. The sheet itself is SuggestSheet.jsx.
import { useUI } from '../../store/useUI.js'
import { todayISO } from '../plan-kit.jsx'
import SuggestSheet from './SuggestSheet.jsx'

/** Opens the suggestions sheet for a day. `dayType` is 'training' or 'rest' (day-type.js). */
export function openSuggest({ date, dayType } = {}) {
  useUI.getState().openSheet(close => <SuggestSheet date={date || todayISO()} dayType={dayType} shut={close} />)
}
