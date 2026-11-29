// The ingredient list of the recipe editor: add a food, set how much (and in what), raw or
// cooked, a note, and foods that can stand in for it.
import Icon from '../../components/Icon.jsx'
import { MenuButton, NumberField, TextField } from '../../components/ui.jsx'
import { nt } from '../i18n.js'
import { newKey } from '../plan-recipe.js'
import { Block, unitOptions, unitsFor } from '../plan-kit.jsx'
import { pickFood } from './FoodPicker.jsx'

const nameOf = f => (f ? f.name + (f.brand ? ' (' + f.brand + ')' : '') : nt('A food that is no longer saved'))

function Ingredient({ item, food, foodsById, onChange, onRemove, onKnown }) {
  const units = unitsFor(food)
  if (!units.includes(item.unit)) units.push(item.unit)
  const name = nameOf(food)
  const addAlt = async () => {
    const f = await pickFood({ title: nt('A substitute for {0}', food?.name || nt('this ingredient')) })
    if (!f || f.id === item.foodId || item.alternatives.includes(f.id)) return
    onKnown(f)
    onChange({ alternatives: [...item.alternatives, f.id] })
  }
  const servings = food?.servings || []
  return <li className="nu-pl-ing">
    <div className="nu-pl-ing-h">
      <span className="nu-pl-ing-name">{name}</span>
      <button className="iconbtn" aria-label={nt('Remove {0}', name)} onClick={onRemove}><Icon name="trash" /></button>
    </div>
    <div className="nu-pl-ing-q">
      <NumberField className="field" nullable value={item.quantity} aria-label={nt('Quantity of {0}', name)} onChange={quantity => onChange({ quantity })} />
      <MenuButton title={nt('Unit of {0}', name)} value={item.unit} options={unitOptions(units)}
        onChange={unit => onChange({ unit, servingId: unit === 'serving' ? (item.servingId || servings[0]?.id || null) : null })} />
      {item.unit === 'serving' && servings.length > 1 && <MenuButton title={nt('Serving of {0}', name)}
        value={item.servingId || servings[0].id} options={servings.map(s => ({ value: s.id, label: s.name }))}
        onChange={servingId => onChange({ servingId })} />}
      <button className={'chip' + (item.state === 'cooked' ? ' on' : '')} aria-pressed={item.state === 'cooked'}
        aria-label={nt('{0}: weighed cooked', name)} onClick={() => onChange({ state: item.state === 'cooked' ? 'raw' : 'cooked' })}>
        {item.state === 'cooked' ? nt('Cooked') : nt('Raw')}
      </button>
    </div>
    <TextField value={item.note} placeholder={nt('Note, for example diced')} aria-label={nt('Note for {0}', name)} onChange={e => onChange({ note: e.target.value })} />
    <div className="chips wrap nu-pl-alts">
      {item.alternatives.map(id => <button key={id} className="chip" aria-label={nt('Remove substitute {0}', foodsById[id]?.name || '')}
        onClick={() => onChange({ alternatives: item.alternatives.filter(x => x !== id) })}>
        {nt('or {0}', foodsById[id]?.name || '…')} <Icon name="xmark" />
      </button>)}
      <button className="chip" onClick={addAlt}>{nt('Add a substitute')}</button>
    </div>
  </li>
}

export default function RecipeFormIngredients({ items, foodsById, setItems, onKnown, unmatched, setUnmatched }) {
  const patch = (k, p) => setItems(items.map(i => (i.k === k ? { ...i, ...p } : i)))
  const add = async (opts = {}) => {
    const f = await pickFood({ title: opts.said ? nt('Find "{0}"', opts.said) : nt('Add an ingredient') })
    if (!f) return false
    onKnown(f)
    setItems([...items, {
      k: newKey(), foodId: f.id, quantity: opts.quantity ?? 100, unit: opts.unit || (f.basis === 'ml' ? 'ml' : 'g'), servingId: null,
      state: 'raw', note: '', alternatives: [],
    }])
    return true
  }
  return <Block title={nt('Ingredients')} count={items.length || null}
    aside={<button className="btn sm primary" onClick={() => add()}><Icon name="plus" /> {nt('Add food')}</button>}>
    {!items.length && !unmatched.length && <p className="muted small">{nt('Add the foods the recipe uses. Pick them from your saved foods so the numbers come from real values.')}</p>}
    <ul className="nu-pl-plain">
      {items.map(i => <Ingredient key={i.k} item={i} food={foodsById[i.foodId]} foodsById={foodsById} onKnown={onKnown}
        onChange={p => patch(i.k, p)} onRemove={() => setItems(items.filter(x => x.k !== i.k))} />)}
    </ul>
    {unmatched.length > 0 && <div className="nu-pl-unmatched">
      <h3>{nt('Not matched yet')}</h3>
      <p className="muted small">{nt('These lines did not match a saved food. Find a food for each, or skip it.')}</p>
      <ul className="nu-pl-plain">
        {unmatched.map((u, n) => <li key={n} className="nu-pl-row">
          <span className="nu-pl-row-main">{u.said}</span>
          <button className="btn sm" onClick={async () => { if (await add(u)) setUnmatched(unmatched.filter((_, j) => j !== n)) }}>{nt('Find food')}</button>
          <button className="btn sm plain" onClick={() => setUnmatched(unmatched.filter((_, j) => j !== n))}>{nt('Skip')}</button>
        </li>)}
      </ul>
    </div>}
  </Block>
}
