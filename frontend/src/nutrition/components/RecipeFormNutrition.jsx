// Live numbers for the recipe being edited, from the same arithmetic the server uses
// (api/nutrition/core/recipe.js). A servings scaler shows the recipe for another number of
// servings without changing it; "Use these amounts" is the only thing that does.
import { useMemo, useState } from 'react'
import { Stepper } from '../../components/ui.jsx'
import { recipeNutrition, scaleRecipe } from '../../../../api/nutrition/core/recipe.js'
import { nt } from '../i18n.js'
import { Block, fmt, money, qtyText } from '../plan-kit.jsx'
import Macros from './Macros.jsx'

export function nutritionOf(recipe, foodsById) {
  const items = (recipe.items || []).filter(i => i.foodId)
  return recipeNutrition({ ...recipe, items }, foodsById)
}

function problemText(p, foodsById) {
  const name = p.name || foodsById[p.foodId]?.name
  const err = p.error === 'food not found' ? nt('is not a saved food any more') : p.error
  return name ? name + ': ' + err : nt('An ingredient {0}', err)
}

export default function RecipeFormNutrition({ recipe, foodsById, currency, onUse }) {
  const [view, setView] = useState(null)
  const n = useMemo(() => nutritionOf(recipe, foodsById), [recipe, foodsById])
  const scaled = view && view !== recipe.servings
  const sc = useMemo(() => {
    if (!scaled) return null
    const r = scaleRecipe({ ...recipe, items: recipe.items.filter(i => i.foodId) }, view)
    return { r, n: recipeNutrition(r, foodsById) }
  }, [scaled, view, recipe, foodsById])
  const shown = sc?.n || n
  const incomplete = shown.total.incomplete || []
  return <Block title={nt('Nutrition')}>
    {!recipe.items.length && <p className="muted small">{nt('Add ingredients to see the numbers.')}</p>}
    {recipe.items.length > 0 && <dl className="nu-pl-nutri">
      <div><dt>{nt('Per serving')}</dt><dd><Macros totals={shown.perServing} /></dd></div>
      <div><dt>{nt('Whole recipe')}</dt><dd><Macros totals={shown.total} /></dd></div>
      {shown.per100Cooked && <div><dt>{nt('Per 100 g cooked')}</dt><dd><Macros totals={shown.per100Cooked} /></dd></div>}
      {shown.servingWeight != null && <div><dt>{nt('One serving weighs')}</dt><dd>{fmt(shown.servingWeight)} g</dd></div>}
      {shown.costPerServing != null && <div><dt>{nt('Cost per serving')}</dt><dd>{money(shown.costPerServing, currency)}</dd></div>}
    </dl>}
    {recipe.items.length > 0 && shown.costPerServing == null && <p className="muted small">{nt('Cost needs a price and package size on every food.')}</p>}
    {incomplete.length > 0 && !shown.problems.length && <p className="muted small">{nt('A plus sign means some ingredient does not have that value saved, so the real figure is higher.')}</p>}
    {shown.problems.length > 0 && <div className="nu-pl-problems" role="alert">
      <b>{nt('These ingredients are not counted yet')}</b>
      <ul>{shown.problems.map((p, i) => <li key={i}>{problemText(p, foodsById)}</li>)}</ul>
    </div>}
    <div className="nu-pl-scaler">
      <Stepper label={nt('View for servings')} value={view || recipe.servings} min={1} step={1} decimal={false}
        ariaLabel={nt('servings to view')} onChange={setView} />
      {scaled && <div className="nu-pl-scaled">
        <p className="muted small">{nt('This is only a view. Your recipe still makes {0} servings.', recipe.servings)}</p>
        <ul className="nu-pl-plain small">
          {sc.r.items.map(i => <li key={i.k || i.foodId + i.unit}>{foodsById[i.foodId]?.name || '?'}: {qtyText(i.quantity, i.unit)}</li>)}
        </ul>
        <button className="btn sm" onClick={() => { onUse(sc.r); setView(null) }}>{nt('Use these amounts')}</button>
      </div>}
    </div>
  </Block>
}
