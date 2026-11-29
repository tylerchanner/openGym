// The title row and section chips every Food screen shares.
import { useLocation, useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { nt } from '../i18n.js'

export const SECTIONS = [
  { path: '', label: 'Today' },
  { path: 'foods', label: 'Foods' },
  { path: 'recipes', label: 'Recipes' },
  { path: 'pantry', label: 'Pantry' },
  { path: 'plan', label: 'Plan' },
  { path: 'shopping', label: 'Shopping' },
  { path: 'insights', label: 'Insights' },
]

/** The chips under a section's title. Detail screens (a food, a recipe) show a back button instead. */
export function SectionNav() {
  const loc = useLocation()
  const nav = useNavigate()
  const cur = loc.pathname.replace(/^\/food\/?/, '').split('/')[0]
  return <div className="chips nu-sections" role="tablist" aria-label={nt('Food sections')}>
    {SECTIONS.map(s => <button key={s.path} role="tab" aria-selected={cur === s.path}
      className={'chip' + (cur === s.path ? ' on' : '')}
      onClick={() => nav('/food' + (s.path ? '/' + s.path : ''), { replace: true })}>{nt(s.label)}</button>)}
  </div>
}

/** The title row every section shares: the title, the assistant and the settings. */
export function FoodHeader({ title, sub, actions }) {
  const nav = useNavigate()
  return <div className="hdr">
    <div style={{ flex: 1 }}>
      <h1>{title}</h1>
      {sub && <div className="sub">{sub}</div>}
    </div>
    {actions}
    <button className="iconbtn" onClick={() => nav('/food/assistant')} aria-label={nt('Food assistant')}><Icon name="sparkles" /></button>
    <button className="iconbtn" onClick={() => nav('/food/settings')} aria-label={nt('Food settings')}><Icon name="gear" /></button>
  </div>
}

/** The title row of a detail screen (one food, one settings page): a back button, the title, actions. */
export function DetailHeader({ title, sub, to = '/food', actions }) {
  const nav = useNavigate()
  return <div className="hdr">
    <button className="iconbtn" onClick={() => nav(to)} aria-label={nt('Back')}><Icon name="chevronLeft" /></button>
    <div style={{ flex: 1 }}>
      <h1 className="nu-h1">{title}</h1>
      {sub && <div className="sub">{sub}</div>}
    </div>
    {actions}
  </div>
}
