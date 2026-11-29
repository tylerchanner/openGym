// The food database: search, filter, sort, favourite, and the ways to add a food (by hand, by
// barcode, from a label photo). Tap a food to edit it.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { SearchField, Segmented } from '../../components/ui.jsx'
import { useUI } from '../../store/useUI.js'
import { foodTotals } from '../../../../api/nutrition/core/nutrients.js'
import { rpc } from '../api.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { KINDS, defaultMeal, msg, todayISO } from '../util.js'
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import Macros from '../components/Macros.jsx'
import { openBarcode } from '../components/Barcode.jsx'
import { openLabelCapture } from '../components/LabelCapture.jsx'

/** The order foods are listed in; relevance (the server's order) wins while searching. */
export function sortFoods(list, sort, searching) {
  if (searching) return list
  const by = {
    recent: (a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0),
    frequent: (a, b) => (b.useCount || 0) - (a.useCount || 0),
    name: (a, b) => String(a.name).localeCompare(String(b.name)),
  }[sort]
  return [...list].sort((a, b) => by(a, b) || String(a.name).localeCompare(String(b.name)))
}

export default function Foods() {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [show, setShow] = useState('all')       // all | favourites | archived
  const [kind, setKind] = useState('')
  const [sort, setSort] = useState('recent')
  const [per, setPer] = useState('100')         // 100 | serving
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), q ? 180 : 0); return () => clearTimeout(t) }, [q])
  const res = useRpc('foods.search', { q: dq, limit: 300, includeArchived: show === 'archived' })
  const settings = useRpc('settings.get')

  const list = useMemo(() => {
    let l = res.data || []
    if (show === 'favourites') l = l.filter(f => f.favourite && !f.archived)
    else if (show === 'archived') l = l.filter(f => f.archived)
    else l = l.filter(f => !f.archived)
    if (kind) l = l.filter(f => f.kind === kind)
    return sortFoods(l, sort, !!dq)
  }, [res.data, show, kind, sort, dq])

  const toggleFav = async f => {
    const before = res.data
    res.setData(before.map(x => x.id === f.id ? { ...x, favourite: !f.favourite } : x))
    try { await rpc('foods.favourite', { id: f.id, favourite: !f.favourite }) }
    catch (e) { res.setData(before); useUI.getState().toast(msg(e)) }
  }
  const addMenu = () => useUI.getState().openSheet(close => {
    const meal = defaultMeal(settings.data?.meals)
    return <div className="sheet-body">
      <div className="sheet-title">{nt('Add a food')}</div>
      <button className="btn tinted" onClick={() => { close(); nav('/food/foods/new') }}><Icon name="pencil" /><span>{nt('Type it in')}</span></button>
      <button className="btn tinted" onClick={() => { close(); openBarcode({ date: todayISO(), meal }) }}><Icon name="qr" /><span>{nt('Scan a barcode')}</span></button>
      <button className="btn tinted" onClick={() => { close(); openLabelCapture({ date: todayISO(), meal }) }}><Icon name="camera" /><span>{nt('Photograph a label')}</span></button>
      <button className="btn plain" onClick={close}>{nt('Cancel')}</button>
    </div>
  })

  return <div className="narrow nu-foods">
    <FoodHeader title={nt('Foods')} sub={res.data ? nt('{0} shown', list.length) : undefined}
      actions={<button className="btn primary sm" onClick={addMenu}><Icon name="plus" /><span>{nt('Add')}</span></button>} />
    <SectionNav />
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder={nt('Search your foods')} aria-label={nt('Search your foods')} />
    <div className="chips nu-filters" role="group" aria-label={nt('Show')}>
      {[['all', 'All'], ['favourites', 'Favourites'], ['archived', 'Archived']].map(([v, l]) => <button key={v} className={'chip' + (show === v ? ' on' : '')} aria-pressed={show === v} onClick={() => setShow(v)}>{nt(l)}</button>)}
      <span className="nu-sep" aria-hidden="true" />
      {KINDS.map(([v, l]) => <button key={v} className={'chip' + (kind === v ? ' on' : '')} aria-pressed={kind === v} onClick={() => setKind(kind === v ? '' : v)}>{nt(l)}</button>)}
    </div>
    <div className="nu-toolrow">
      <Segmented value={sort} onChange={setSort} options={[{ value: 'recent', label: nt('Recent') }, { value: 'frequent', label: nt('Frequent') }, { value: 'name', label: nt('A to Z') }]} />
      <Segmented value={per} onChange={setPer} options={[{ value: '100', label: nt('Per 100') }, { value: 'serving', label: nt('Per serving') }]} />
    </div>

    {res.error && <div className="nu-error" role="alert">{res.error.message}<button className="btn xs tinted" onClick={res.reload}>{nt('Try again')}</button></div>}
    {res.loading && !res.data && <div className="nu-loading" aria-busy="true" />}
    {res.data && !list.length && <div className="muted nu-empty">
      {dq ? nt('No food matches "{0}".', dq) : show === 'favourites' ? nt('No favourites yet. Tap the star on a food.') : show === 'archived' ? nt('Nothing is archived.') : nt('No foods yet. Add one by hand, by barcode or from a label photo.')}
    </div>}
    <ul className="nu-list" aria-busy={res.loading}>
      {list.map(f => <li key={f.id} className="nu-foodrow">
        <button className="nu-row" onClick={() => nav('/food/foods/' + f.id)}>
          <span className="nu-row-main">
            <span className="nu-row-title">{f.name}</span>
            <span className="muted small"> {[f.brand, f.retailer].filter(Boolean).join(' · ')}</span>
            <span className="small nu-row-sub"><Values food={f} per={per} />
              {!f.verified && <span className="nu-badge">{nt('Unchecked')}</span>}</span>
          </span>
        </button>
        <button className={'iconbtn nu-fav' + (f.favourite ? ' on' : '')} aria-pressed={!!f.favourite}
          aria-label={f.favourite ? nt('Remove {0} from favourites', f.name) : nt('Add {0} to favourites', f.name)} onClick={() => toggleFav(f)}>
          <Icon name={f.favourite ? 'starFill' : 'star'} />
        </button>
      </li>)}
    </ul>
  </div>
}

function Values({ food, per }) {
  const unit = food.basis === 'ml' ? 'ml' : 'g'
  if (per === 'serving') {
    const s = (food.servings || []).find(x => !x.variable && x.amount > 0)
    if (s) { try { return <><span className="muted">{nt('1 {0}: ', s.name)}</span><Macros totals={foodTotals(food, { quantity: 1, unit: 'serving', servingId: s.id }).totals} /></> } catch { /* fall through */ } }
  }
  return <><span className="muted">{nt('per 100 {0}: ', unit)}</span><Macros totals={food.per100} /></>
}
