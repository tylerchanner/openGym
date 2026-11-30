// One recipe: edit it, see its numbers as you type, log a portion, prepare a batch.
// Route recipes/:id, or recipes/new (optionally with location.state.draft from the assistant).
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { emptyRecipe, loadFoods, mergeDraft, toEditable, toPayload } from '../plan-recipe.js'
import { ErrorLine, Loading, attempt, errText, notify, useSettings } from '../plan-kit.jsx'
import { openImportRecipe } from '../components/RecipeFormImport.jsx'
import { openLogPortion, openPrepareBatch } from '../components/RecipeFormCook.jsx'
import RecipeFormFields from '../components/RecipeFormFields.jsx'
import RecipeFormIngredients from '../components/RecipeFormIngredients.jsx'
import RecipeFormNutrition from '../components/RecipeFormNutrition.jsx'
import { planConfirm } from '../components/PlanSheets.jsx'

export default function RecipeEdit() {
  const { id } = useParams()
  const nav = useNavigate()
  const loc = useLocation()
  const isNew = id === 'new'
  const { currency } = useSettings()
  const [recipe, setRecipe] = useState(null)
  const [foodsById, setFoods] = useState({})
  const [unmatched, setUnmatched] = useState([])
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const tried = useRef(new Set())
  const stale = useRef([])   // photos replaced or removed in the editor: deleted once the recipe is saved without them

  const load = () => {
    setError(null)
    const draft = loc.state?.draft
    if (isNew) {
      setRecipe(draft ? toEditable(draft) : emptyRecipe())
      setUnmatched(loc.state?.unmatched || [])
      setDirty(!!draft)
      return
    }
    setRecipe(null)
    rpc('recipes.get', { id }).then(r => { setRecipe(toEditable(r)); setDirty(false) }, e => setError(errText(e)))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id])

  // The foods behind the ingredients, fetched as they appear (also after an import).
  useEffect(() => {
    if (!recipe) return
    const need = recipe.items.some(i => i.foodId && !foodsById[i.foodId] && !tried.current.has(i.foodId))
      || recipe.items.some(i => i.alternatives.some(a => !foodsById[a] && !tried.current.has(a)))
    if (!need) return
    // Marked before the fetch so an edit meanwhile does not ask twice; a food that fails is not retried.
    recipe.items.forEach(i => [i.foodId, ...i.alternatives].forEach(x => tried.current.add(x)))
    loadFoods(recipe, foodsById).then(f => setFoods(m => ({ ...m, ...f })))
  }, [recipe, foodsById])

  const set = patch => {
    if ('photo' in patch && recipe.photo && recipe.photo !== patch.photo) stale.current.push(recipe.photo)
    setRecipe(r => ({ ...r, ...patch })); setDirty(true)
  }
  const known = f => setFoods(m => (m[f.id] ? m : { ...m, [f.id]: f }))

  const save = async () => {
    if (!recipe.name.trim()) { setError(nt('Give the recipe a name first.')); return null }
    setBusy(true); setError(null)
    try {
      const saved = await rpc('recipes.save', { recipe: toPayload(recipe) })
      setRecipe(toEditable(saved)); setDirty(false)
      for (const p of new Set(stale.current)) if (p !== saved.photo) rpc('photos.delete', { id: p }).catch(() => {})
      stale.current = []
      notify(nt('Recipe saved.'))
      if (isNew) nav('/food/recipes/' + saved.id, { replace: true })
      return saved
    } catch (e) { setError(errText(e)); return null } finally { setBusy(false) }
  }
  const archive = async () => {
    const r = await attempt(() => rpc('recipes.archive', { id: recipe.id, archived: !recipe.archived }))
    if (r) { set({ archived: r.archived }); setDirty(false); notify(r.archived ? nt('Archived. It no longer shows in your list.') : nt('Back in your list.')) }
  }
  const remove = async () => {
    if (!await planConfirm({ title: nt('Delete {0}?', recipe.name), message: nt('This cannot be undone. A recipe you have logged or planned cannot be deleted: archive it instead.'), confirmText: nt('Delete'), danger: true })) return
    try { await rpc('recipes.delete', { id: recipe.id }); notify(nt('Recipe deleted.')); nav('/food/recipes', { replace: true }) } catch (e) { setError(errText(e)) }
  }
  const imported = ({ draft, unmatched: um }) => {
    setRecipe(r => mergeDraft(r, draft)); setDirty(true)
    setFoods(m => ({ ...m, ...Object.fromEntries((draft.items || []).filter(i => i.food).map(i => [i.food.id, i.food])) }))
    setUnmatched(u => [...u, ...(um || [])])
  }

  const back = <button className="iconbtn" onClick={() => nav('/food/recipes')} aria-label={nt('Back to recipes')}><Icon name="chevronLeft" /></button>
  if (error && !recipe) return <div className="narrow"><div className="hdr">{back}<div style={{ flex: 1 }}><h1>{nt('Recipe')}</h1></div></div><ErrorLine error={error} onRetry={load} /></div>
  if (!recipe) return <div className="narrow"><div className="hdr">{back}<div style={{ flex: 1 }}><h1>{nt('Recipe')}</h1></div></div><Loading what={nt('Loading the recipe...')} /></div>

  const canCook = !isNew && !dirty && !!recipe.id
  return <div className="narrow nu-pl-page">
    <div className="hdr">
      {back}
      <div style={{ flex: 1 }}>
        <h1>{recipe.name || (isNew ? nt('New recipe') : nt('Recipe'))}</h1>
        {recipe.archived && <div className="sub">{nt('Archived')}</div>}
      </div>
      <button className="btn primary sm" disabled={busy || (!dirty && !isNew)} onClick={save}>{busy ? nt('Saving...') : nt('Save')}</button>
    </div>
    <ErrorLine error={error} />
    <div className="nu-pl-toolbar">
      <button className="btn sm" onClick={() => openImportRecipe(imported)}><Icon name="clipboard" /> {nt('Import from text')}</button>
    </div>
    <RecipeFormFields recipe={recipe} set={set} />
    <RecipeFormIngredients items={recipe.items} foodsById={foodsById} onKnown={known} unmatched={unmatched} setUnmatched={setUnmatched}
      setItems={items => set({ items })} />
    <RecipeFormNutrition recipe={recipe} foodsById={foodsById} currency={currency}
      onUse={r => set({ servings: r.servings, cookedWeight: r.cookedWeight, items: recipe.items.map(it => ({ ...it, quantity: r.items.find(x => x.k === it.k)?.quantity ?? it.quantity })) })} />
    <section className="nu-pl-block">
      <div className="nu-pl-actions wrap">
        <button className="btn" disabled={!canCook} onClick={() => openLogPortion(recipe, foodsById)}>{nt('Log a portion')}</button>
        <button className="btn" disabled={!canCook} onClick={() => openPrepareBatch(recipe)}>{nt('Prepare a batch')}</button>
      </div>
      {!canCook && <p className="muted small">{isNew ? nt('Save the recipe to log it or prepare a batch.') : nt('Save your changes to log it or prepare a batch.')}</p>}
      {!isNew && <div className="nu-pl-actions wrap">
        <button className="btn plain" onClick={archive}>{recipe.archived ? nt('Restore from archive') : nt('Archive')}</button>
        <button className="btn danger" onClick={remove}>{nt('Delete')}</button>
      </div>}
    </section>
  </div>
}
