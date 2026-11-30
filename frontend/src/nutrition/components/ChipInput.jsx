// Free-text chips: type, press Enter or the add button, remove with the x. Nothing is prefilled.
import { useState } from 'react'
import Icon from '../../components/Icon.jsx'
import { TextField } from '../../components/ui.jsx'
import { nt } from '../i18n.js'

export default function ChipInput({ label, values, onChange, placeholder }) {
  const [text, setText] = useState('')
  const add = () => {
    const v = text.trim()
    if (v && !values.some(x => x.toLowerCase() === v.toLowerCase())) onChange([...values, v])
    setText('')
  }
  return <div className="nu-chipinput">
    <label className="nu-label">{label}
      <div className="nu-inline">
        <TextField aria-label={label} value={text} placeholder={placeholder} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button type="button" className="btn tinted sm" onClick={add} disabled={!text.trim()}>{nt('Add')}</button>
      </div>
    </label>
    {values.length > 0 && <ul className="nu-tags" aria-label={label}>
      {values.map(v => <li key={v} className="nu-tag">{v}
        <button type="button" className="nu-tag-x" onClick={() => onChange(values.filter(x => x !== v))} aria-label={nt('Remove {0}', v)}><Icon name="xmark" /></button>
      </li>)}
    </ul>}
  </div>
}
