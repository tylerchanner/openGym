// "Generate with AI": the assistant proposes a week from your saved recipes and foods. Nothing is
// saved until you tick entries and confirm, and the numbers on a proposal come from your own data.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { Check, TextArea } from '../../components/ui.jsx'
import { rpc, rpcAi } from '../api.js'
import { nt } from '../i18n.js'
import { errText, fmt, notify, showDate } from '../plan-kit.jsx'
import { entryPayload } from './PlanAdd.jsx'
import { describeEntry } from './PlanDay.jsx'

function AiSheet({ from, to, mealName, onSaved, shut }) {
  const [text, setText] = useState('')
  const [phase, setPhase] = useState('ask')
  const [proposal, setProposal] = useState(null)
  const [picked, setPicked] = useState({})
  const [error, setError] = useState(null)
  const ask = async () => {
    setPhase('wait'); setError(null)
    try {
      const r = await rpcAi('ai.plan', { from, to, text: text.trim() || undefined })
      setProposal(r); setPicked(Object.fromEntries((r.entries || []).map((_, i) => [i, true])))
      setPhase('review')
    } catch (e) { setError(errText(e)); setPhase('ask') }
  }
  const chosen = (proposal?.entries || []).filter((_, i) => picked[i])
  const save = async () => {
    setPhase('wait'); setError(null)
    let saved = 0
    try {
      for (const e of chosen) { await rpc('plan.save', { entry: entryPayload(e) }); saved++ }
      notify(nt('{0} meals added to your plan. Nothing is logged until you eat it.', saved)); onSaved(); shut()
    } catch (e) {
      setError(nt('Saved {0} before this stopped: {1}', saved, errText(e)))
      // What was saved is not offered again.
      const left = chosen.slice(saved)
      setProposal(p => ({ ...p, entries: left })); setPicked(Object.fromEntries(left.map((_, i) => [i, true]))); setPhase('review')
      if (saved) onSaved()
    }
  }
  if (phase === 'review') return <div className="nu-pl-sheet">
    <h3>{nt('A suggested week')}</h3>
    <p className="muted small">{nt('These are suggestions. Untick what you do not want, then add them to your plan. Nothing is logged.')}</p>
    {proposal.note && <p className="small">{proposal.note}</p>}
    <ul className="nu-pl-plain">
      {proposal.entries.map((e, i) => {
        const d = describeEntry(e)
        return <li key={i} className="nu-pl-row">
          <Check checked={!!picked[i]} onChange={v => setPicked(p => ({ ...p, [i]: v }))} label={nt('Include {0}', d.name)} />
          <span className="nu-pl-row-main"><span className="nu-pl-title">{d.name}</span>
            <span className="muted small">{showDate(e.date)} · {mealName(e.meal)} · {d.amount}{e.totals?.kcal != null ? ' · ' + fmt(e.totals.kcal) + ' kcal' : ''}</span></span>
        </li>
      })}
    </ul>
    {!proposal.entries.length && <p className="muted">{nt('Nothing proposed.')}</p>}
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Discard')}</button>
      <button className="btn primary" disabled={!chosen.length} onClick={save}>{nt('Add {0} to the plan', chosen.length)}</button>
    </div>
  </div>
  return <div className="nu-pl-sheet">
    <h3>{nt('Generate with AI')}</h3>
    <p className="muted small">{nt('The assistant picks from your saved recipes and foods for {0} to {1}. You confirm each meal before it is saved.', showDate(from), showDate(to))}</p>
    <TextArea rows={3} value={text} aria-label={nt('Anything to bear in mind')} placeholder={nt('Anything to bear in mind? For example: batch cook on Sunday, quick dinners on gym days.')} onChange={e => setText(e.target.value)} />
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      <button className="btn primary" disabled={phase === 'wait'} onClick={ask}>{phase === 'wait' ? nt('Thinking...') : nt('Suggest a week')}</button>
    </div>
  </div>
}

export function openPlanAi(props) {
  useUI.getState().openSheet(shut => <AiSheet {...props} shut={shut} />)
}
