// A date and a meal: the two answers behind "log this", "plan this" and "move this".
// WhenFields sits inside a sheet; askWhen() is the sheet on its own and resolves to
// { date, meal } or null when it is closed.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import DateField from '../../components/DateField.jsx'
import { nt } from '../i18n.js'
import { defaultMeal, todayISO, useSettings } from '../plan-kit.jsx'

export function WhenFields({ date, meal, onDate, onMeal, meals }) {
  return <div className="nu-pl-when">
    <DateField value={date} onChange={onDate} label={nt('Day')} />
    <div className="chips wrap" role="group" aria-label={nt('Meal')}>
      {meals.map(m => <button key={m.id} className={'chip' + (m.id === meal ? ' on' : '')} aria-pressed={m.id === meal}
        onClick={() => onMeal(m.id)}>{m.name}</button>)}
    </div>
  </div>
}

function WhenSheet({ title, date: d0, meal: m0, confirm, children, onDone, close }) {
  const { meals } = useSettings()
  const [date, setDate] = useState(d0 || todayISO())
  const [meal, setMeal] = useState(m0 || null)
  const chosen = meal || defaultMeal(meals)
  return <div className="nu-pl-sheet">
    <h3>{title}</h3>
    <WhenFields date={date} meal={chosen} meals={meals} onDate={setDate} onMeal={setMeal} />
    {children}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={() => { close(); onDone(null) }}>{nt('Cancel')}</button>
      <button className="btn primary" onClick={() => { onDone({ date, meal: chosen }); close() }}>{confirm || nt('OK')}</button>
    </div>
  </div>
}

export function askWhen({ title, date, meal, confirm, note } = {}) {
  return new Promise(resolve => {
    let done = false
    const finish = v => { if (!done) { done = true; resolve(v) } }
    const sheet = useUI.getState().openSheet(close => <WhenSheet title={title || nt('When?')} date={date} meal={meal} confirm={confirm}
      onDone={finish} close={close}>{note && <p className="muted small">{note}</p>}</WhenSheet>)
    const unsub = useUI.subscribe(s => { if (!s.sheets.some(x => x.id === sheet.id)) { unsub(); finish(null) } })
  })
}
