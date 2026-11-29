// Your recipes: search, filter by tag or rating, and see at a glance what each gives per serving
// and whether the pantry has what it needs.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { SearchField } from '../../components/ui.jsx'
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import Macros from '../components/Macros.jsx'
import { nt } from '../i18n.js'
import { canMake } from '../plan-stock.js'
import { Empty, ErrorLine, Loading, fmt, todayISO, useRpcData } from '../plan-kit.jsx'

export function RecipeRow({ recipe, ready, onOpen }) {
  const mins = (recipe.prepMin || 0) + (recipe.cookMin || 0)
  const per = recipe.nutrition?.perServing
  return <li>
    <button className="nu-pl-card nu-pl-tap" onClick={() => onOpen(recipe.id)}>
      <span className="nu-pl-row-main">
        <span className="nu-pl-title">{recipe.name}{recipe.archived && <span className="nu-pl-tag muted"> {nt('archived')}</span>}</span>
        <span className="muted small">
          {nt('per serving')}: {per ? <Macros totals={per} /> : '–'}
        </span>
        <span className="nu-pl-meta muted small">
          {mins > 0 && <span>{nt('{0} min', mins)}</span>}
          <span>{nt('{0} servings', recipe.servings)}</span>
          {recipe.rating != null && <span aria-label={nt('{0} stars', recipe.rating)}><Icon name="starFill" /> {recipe.rating}</span>}
        </span>
        {recipe.tags?.length > 0 && <span className="nu-pl-tags small">{recipe.tags.map(t => <span key={t} className="nu-pl-tag">{t}</span>)}</span>}
      </span>
      {ready && <span className="nu-pl-badge ok">{nt('Can make now')}</span>}
    </button>
  </li>
}

export default function Recipes() {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [tag, setTag] = useState(null)
  const [top, setTop] = useState(false)
  const [archived, setArchived] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 200); return () => clearTimeout(t) }, [q])
  const list = useRpcData('recipes.list', { q: dq || undefined, includeArchived: archived })
  const pantry = useRpcData('pantry.list', {})
  const all = list.data || []
  const tags = useMemo(() => [...new Set(all.flatMap(r => r.tags || []))].sort(), [all])
  const shown = all.filter(r => (!tag || r.tags?.includes(tag)) && (!top || (r.rating || 0) >= 4))
  const today = todayISO()
  const ready = useMemo(() => new Set(pantry.data ? shown.filter(r => canMake(r, pantry.data.items, today).ok).map(r => r.id) : []), [shown, pantry.data, today])
  return <div className="narrow nu-pl-page">
    <FoodHeader title={nt('Recipes')} sub={list.data ? nt('{0} recipes', all.length) : undefined}
      actions={<button className="btn primary sm" onClick={() => nav('/food/recipes/new')}><Icon name="plus" /> {nt('New')}</button>} />
    <SectionNav />
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder={nt('Search recipes')} aria-label={nt('Search recipes')} />
    <div className="chips wrap nu-pl-filters" role="group" aria-label={nt('Filters')}>
      <button className={'chip' + (top ? ' on' : '')} aria-pressed={top} onClick={() => setTop(!top)}>{nt('Rated 4 or more')}</button>
      <button className={'chip' + (archived ? ' on' : '')} aria-pressed={archived} onClick={() => setArchived(!archived)}>{nt('Show archived')}</button>
      {tags.map(t => <button key={t} className={'chip' + (tag === t ? ' on' : '')} aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>{t}</button>)}
    </div>
    <ErrorLine error={list.error} onRetry={list.reload} />
    {list.loading && !list.data && <Loading what={nt('Loading recipes...')} />}
    {list.data && !shown.length && <Empty>{all.length
      ? nt('No recipe matches those filters.')
      : q ? nt('No recipe matches "{0}".', q) : nt('No recipes yet. Add one, or import one from pasted text.')}</Empty>}
    <ul className="nu-pl-plain" aria-busy={list.loading}>
      {shown.map(r => <RecipeRow key={r.id} recipe={r} ready={ready.has(r.id)} onOpen={id => nav('/food/recipes/' + id)} />)}
    </ul>
    {pantry.data && ready.size > 0 && <p className="muted small">{nt('"Can make now" is a rough check against your pantry: {0} of {1} shown.', fmt(ready.size), fmt(shown.length))}</p>}
  </div>
}
