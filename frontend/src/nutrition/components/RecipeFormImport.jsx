// "Import from text": paste a recipe and get a draft. With the AI set up the server reads it
// (ai.recipe); without it a plain line reader does (plan-recipe-text.js). Web addresses are not
// fetched: copying the text out of the page is the supported way.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { TextArea } from '../../components/ui.jsx'
import { rpc, rpcAi } from '../api.js'
import { nt } from '../i18n.js'
import { matchIngredients, parseRecipeText } from '../plan-recipe-text.js'
import { errText, useRpcData } from '../plan-kit.jsx'

function ImportSheet({ onDraft, shut }) {
  const ai = useRpcData('ai.status', {})
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const available = !!ai.data?.available
  const run = async useAi => {
    setBusy(true); setError(null)
    try {
      let out
      if (useAi) {
        const r = await rpcAi('ai.recipe', { text })
        out = { draft: r.draft, unmatched: r.unmatched || [] }
      } else {
        const parsed = parseRecipeText(text)
        if (!parsed.ingredients.length && !parsed.instructions) throw new Error(nt('No ingredients or method found. Paste the recipe text with one ingredient per line.'))
        const d = await matchIngredients(parsed, q => rpc('foods.search', { q, limit: 3 }))
        const { unmatched, ...draft } = d
        out = { draft, unmatched }
      }
      onDraft(out)
      shut()
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return <div className="nu-pl-sheet">
    <h3>{nt('Import from text')}</h3>
    <p className="muted small">{nt('Paste the recipe here: its ingredients, one per line, and the method. Web addresses are not opened. Copy the text from the page and paste it in.')}</p>
    <TextArea rows={10} value={text} aria-label={nt('Recipe text')} placeholder={nt('Chicken pasta\nServes 4\n500 g chicken breast\n300 g pasta\n...')} onChange={e => setText(e.target.value)} />
    {available
      ? <p className="muted small">{nt('The AI assistant ({0}) will read this. {1}', ai.data.providerLabel || ai.data.provider || '', ai.data.sends || '')}</p>
      : <p className="muted small">{nt('The AI assistant is not set up, so a simple reader splits the lines and looks each food up in your saved foods. Check the result.')}</p>}
    {error && <div className="nu-pl-error" role="alert">{error}</div>}
    <div className="nu-pl-actions">
      <button className="btn plain" onClick={shut}>{nt('Cancel')}</button>
      {available && <button className="btn" disabled={busy || !text.trim()} onClick={() => run(false)}>{nt('Read without AI')}</button>}
      <button className="btn primary" disabled={busy || !text.trim() || ai.loading} onClick={() => run(available)}>{busy ? nt('Reading...') : nt('Read recipe')}</button>
    </div>
  </div>
}

export function openImportRecipe(onDraft) {
  useUI.getState().openSheet(shut => <ImportSheet onDraft={onDraft} shut={shut} />)
}
