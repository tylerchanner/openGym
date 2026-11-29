// Missing, estimated and warning lines of a draft food, in words.
import { LABELS } from '../../../../api/nutrition/core/nutrients.js'
import { nt } from '../i18n.js'

const words = list => list.map(k => (LABELS[k] || k).toLowerCase()).join(', ')

export default function Flags({ draft }) {
  const { missing = [], estimated = [], warnings = [] } = draft
  return <>
    {warnings.length > 0 && <ul className="nu-warn" role="alert">{warnings.map(w => <li key={w}>{w}</li>)}</ul>}
    {missing.length > 0 && <p className="small nu-flag">{nt('Not found: {0}. They stay unknown, not zero.', words(missing))}</p>}
    {estimated.length > 0 && <p className="small nu-flag">{nt('Worked out from other values: {0}.', words(estimated))}</p>}
  </>
}

