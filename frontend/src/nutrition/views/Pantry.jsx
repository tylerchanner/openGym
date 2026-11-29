// What you have: grouped by where it is kept, with what needs using up at the top. Amounts are
// optional on purpose (a row can just be ok, low or out), so keeping it up to date is a tap.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import Macros from '../components/Macros.jsx'
import { openAddStock, openBought } from '../components/PantryAdd.jsx'
import { BatchRow, openBatch } from '../components/PantryBatch.jsx'
import PantryPrepared from '../components/PantryPrepared.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { Block, Empty, ErrorLine, LOCATIONS, Loading, errText, expiryInfo, locationLabel, todayISO, useRpcData } from '../plan-kit.jsx'

/** The pantry's alert lists as rows, whether the server sent the rows or their ids. */
export const alertRows = (list, items) => {
  const byId = new Map(items.map(i => [i.id, i]))
  return (list || []).map(x => (typeof x === 'string' ? byId.get(x) : byId.get(x?.id) || x)).filter(Boolean)
}

function Alerts({ data, today, onOpen }) {
  const groups = [
    [nt('Expired'), alertRows(data.alerts?.expired, data.items), 'bad'],
    [nt('Use soon'), alertRows(data.alerts?.expiring, data.items), 'warn'],
    [nt('Running low'), alertRows(data.alerts?.low, data.items), 'warn'],
  ].filter(g => g[1].length)
  if (!groups.length) return null
  return <Block title={nt('Needs attention')} className="nu-pl-alerts">
    {groups.map(([label, rows, tone]) => <div key={label} className="nu-pl-alertgroup">
      <h3 className={'nu-pl-flag ' + tone}>{label} <span>{rows.length}</span></h3>
      <div className="chips wrap">
        {rows.map(r => <button key={r.id} className="chip" onClick={() => onOpen(r)}>
          {r.food?.name || '?'}{label !== nt('Running low') && r.expires ? ' · ' + (expiryInfo(r.expires, today)?.text || '') : ''}
        </button>)}
      </div>
    </div>)}
  </Block>
}

function WhatCanIMake() {
  const nav = useNavigate()
  const [state, setState] = useState({ loading: false, error: null, results: null })
  const go = async () => {
    setState({ loading: true, error: null, results: null })
    try {
      const r = await rpc('suggest', { date: todayISO(), filters: { readyNow: true } })
      setState({ loading: false, error: null, results: (r.results || []).filter(x => x.canMakeNow !== false) })
    } catch (e) { setState({ loading: false, error: errText(e), results: null }) }
  }
  return <Block title={nt('What can I make?')}
    aside={<button className="btn sm" disabled={state.loading} onClick={go}>{state.loading ? nt('Looking...') : state.results ? nt('Refresh') : nt('Show me')}</button>}>
    <ErrorLine error={state.error} />
    {!state.results && !state.error && <p className="muted small">{nt('Recipes whose ingredients are all in stock.')}</p>}
    {state.results && !state.results.length && <Empty>{nt('Nothing in your recipes is fully in stock right now.')}</Empty>}
    <ul className="nu-pl-plain">
      {(state.results || []).map(s => <li key={s.kind + s.id}>
        <button className="nu-pl-card nu-pl-tap" onClick={() => nav(s.kind === 'recipe' ? '/food/recipes/' + s.id : '/food')}>
          <span className="nu-pl-row-main"><span className="nu-pl-title">{s.name}</span>
            <span className="small"><Macros totals={s.perServing} /> {s.minutes ? <span className="muted"> · {nt('{0} min', s.minutes)}</span> : null}</span></span>
          <Icon name="chevronRight" />
        </button>
      </li>)}
    </ul>
  </Block>
}

export default function Pantry() {
  const r = useRpcData('pantry.list', {})
  const today = todayISO()
  const data = r.data
  const byLocation = useMemo(() => {
    const out = new Map(LOCATIONS.map(l => [l, new Map()]))
    for (const it of data?.items || []) {
      const loc = out.has(it.location) ? it.location : 'other'
      const foods = out.get(loc)
      if (!foods.has(it.foodId)) foods.set(it.foodId, [])
      foods.get(it.foodId).push(it)
    }
    return out
  }, [data])
  const open = item => openBatch(item, r.reload)
  const empty = data && !data.items.length && !data.prepared?.length
  return <div className="narrow nu-pl-page">
    <FoodHeader title={nt('Pantry')} sub={data ? nt('{0} items', data.items.length) : undefined} />
    <SectionNav />
    <div className="nu-pl-actions wrap">
      <button className="btn primary sm" onClick={() => openBought(r.reload)}><Icon name="basket" /> {nt('I bought these')}</button>
      <button className="btn sm" onClick={() => openAddStock(r.reload)}><Icon name="plus" /> {nt('Add one food')}</button>
    </div>
    <ErrorLine error={r.error} onRetry={r.reload} />
    {r.loading && !data && <Loading what={nt('Loading the pantry...')} />}
    {empty && <Empty>{nt('Nothing in the pantry yet. Add what you have, or tick items off a shopping list and add them here.')}</Empty>}
    {data && <>
      <Alerts data={data} today={today} onOpen={open} />
      <PantryPrepared batches={data.prepared} today={today} onChanged={r.reload} />
      {LOCATIONS.map(loc => {
        const foods = byLocation.get(loc)
        const count = [...foods.values()].reduce((n, rows) => n + rows.length, 0)
        if (!count) return null
        return <Block key={loc} title={locationLabel(loc)} count={count}>
          {[...foods.entries()].map(([foodId, rows]) => <div key={foodId} className="nu-pl-foodgroup">
            {rows.length > 1 && <h3 className="nu-pl-foodname">{rows[0].food?.name} <span className="muted">{nt('{0} batches', rows.length)}</span></h3>}
            <ul className="nu-pl-plain">{rows.map(it => <BatchRow key={it.id} item={it} today={today} onOpen={open} />)}</ul>
          </div>)}
        </Block>
      })}
    </>}
    <WhatCanIMake />
  </div>
}
