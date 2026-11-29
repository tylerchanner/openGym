// The diary for one day: what is eaten and left, the meals, and the fastest ways to add food.
// Any date can be opened, so yesterday's dinner can be logged tomorrow morning.
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import DateField, { datePickerSheet } from '../../components/DateField.jsx'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { fmtDate } from '../../lib/format.js'
import { rpc } from '../api.js'
import { dayTypeOf } from '../day-type.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { addDays, entryToItem, mealName, msg, onDiaryChanged, todayISO, visibleMeals, defaultMeal } from '../util.js'
import { FoodHeader, SectionNav } from '../components/Header.jsx'
import DaySummary from '../components/DaySummary.jsx'
import { MacroLine, kcalText } from '../components/Macros.jsx'
import { openQuickAdd } from '../components/QuickAdd.jsx'
import { openEntryEdit } from '../components/EntryEdit.jsx'
import { openBarcode } from '../components/Barcode.jsx'
import { openLabelCapture } from '../components/LabelCapture.jsx'
import { openSuggest } from '../components/Suggest.jsx'
import { copied } from '../components/logging.jsx'
import { promptText } from '../components/Prompt.jsx'

export default function Today() {
  const nav = useNavigate()
  const loc = useLocation()
  const S = useStore(s => s.S)
  const [date, setDate] = useState(() => /^\d{4}-\d{2}-\d{2}$/.test(loc.state?.date || '') ? loc.state.date : todayISO())
  const dayType = dayTypeOf(S, date)
  const day = useRpc('diary.day', { date, dayType })
  const settings = useRpc('settings.get')
  const ai = useRpc('ai.status')
  const quick = useRpc('foods.quick')
  const { reload: reloadDay } = day, { reload: reloadQuick } = quick
  useEffect(() => onDiaryChanged(() => { reloadDay(); reloadQuick() }), [reloadDay, reloadQuick])

  const meals = settings.data?.meals
  const fresh = !!day.data && (day.data.date ?? date) === date
  const entries = fresh ? day.data.entries || [] : []
  const shown = visibleMeals(meals, entries)
  const isToday = date === todayISO()
  const mealNow = defaultMeal(meals)
  const aiOn = !!ai.data?.available
  const groupSize = e => (e.groupId ? entries.filter(x => x.groupId === e.groupId).length : 1)

  const add = meal => openQuickAdd({ date, meal })
  const copyFrom = async (fromDate, fromMeal, toMeal) => {
    try {
      const r = await rpc('diary.copy', { fromDate, ...(fromMeal ? { fromMeal } : {}), toDate: date, ...(toMeal ? { toMeal } : {}) })
      copied(r, r.entries?.length ? nt('Copied {0} items from {1}', r.entries.length, fmtDate(fromDate, true)) : nt('Nothing to copy from {0}', fmtDate(fromDate, true)))
    } catch (e) { useUI.getState().toast(msg(e)) }
  }
  const pickDay = (label, then) => datePickerSheet({ value: addDays(date, -1), label, onPick: then })
  const saveTemplate = async (meal) => {
    const items = entries.filter(e => e.meal === meal).map(entryToItem)
    const name = await promptText({ title: nt('Save as a template'), label: nt('Name'), initial: mealName(meals, meal) })
    if (!name) return
    try { await rpc('templates.save', { template: { name, items } }); reloadQuick(); useUI.getState().toast(nt('Template saved: {0}', name)) }
    catch (e) { useUI.getState().toast(msg(e)) }
  }
  const mealMenu = m => useUI.getState().openSheet(close => <div className="sheet-body">
    <div className="sheet-title">{m.name}</div>
    <button className="btn tinted" onClick={() => { close(); pickDay(nt('Copy {0} from', m.name.toLowerCase()), d => copyFrom(d, m.id, m.id)) }}><Icon name="copy" /><span>{nt('Copy {0} from another day', m.name.toLowerCase())}</span></button>
    <button className="btn tinted" disabled={!entries.some(e => e.meal === m.id)} onClick={() => { close(); saveTemplate(m.id) }}><Icon name="clipboard" /><span>{nt('Save as a template')}</span></button>
    <button className="btn plain" onClick={close}>{nt('Close')}</button>
  </div>)
  const dayMenu = () => useUI.getState().openSheet(close => <div className="sheet-body">
    <div className="sheet-title">{nt('This day')}</div>
    <button className="btn tinted" onClick={() => { close(); copyFrom(addDays(date, -1)) }}><Icon name="repeat" /><span>{isToday ? nt('Copy yesterday here') : nt('Copy the day before here')}</span></button>
    <button className="btn tinted" onClick={() => { close(); pickDay(nt('Repeat a day'), d => copyFrom(d)) }}><Icon name="calendar" /><span>{nt('Repeat another day here')}</span></button>
    <button className="btn plain" onClick={close}>{nt('Close')}</button>
  </div>)

  const recent = (quick.data?.recent || []).slice(0, 6)
  const loading = !fresh && !day.error
  return <div className="narrow nu-today">
    <FoodHeader title={isToday ? nt('Today') : fmtDate(date, true)} sub={isToday ? fmtDate(date, true, true) : fmtDate(date, false, true)} />
    <SectionNav />

    <div className="nu-datebar">
      <button className="iconbtn" onClick={() => setDate(addDays(date, -1))} aria-label={nt('Previous day')}><Icon name="chevronLeft" /></button>
      <DateField compact value={date} onChange={d => d && setDate(d)} label={nt('Day')} />
      <button className="iconbtn" onClick={() => setDate(addDays(date, 1))} aria-label={nt('Next day')}><Icon name="chevronRight" /></button>
      {!isToday && <button className="btn tinted sm" onClick={() => setDate(todayISO())}>{nt('Today')}</button>}
      <span style={{ flex: 1 }} />
      <button className="iconbtn" onClick={dayMenu} aria-label={nt('Day actions')} aria-haspopup="dialog"><Icon name="more" /></button>
    </div>

    {day.error && <div className="nu-error" role="alert">
      {day.error.message}
      <button className="btn xs tinted" onClick={reloadDay}>{nt('Try again')}</button>
    </div>}
    {loading ? <div className="card nu-skel" aria-busy="true" aria-label={nt('Loading the day')} />
      : fresh && <DaySummary day={day.data} />}

    <button className="btn primary nu-quick" onClick={() => add(mealNow)}><Icon name="plus" /><span>{nt('Quick add')}</span></button>
    <div className="nu-tools">
      <button className="nu-tool" onClick={() => openBarcode({ date, meal: mealNow })}><Icon name="qr" /><span>{nt('Scan barcode')}</span></button>
      <button className="nu-tool" onClick={() => openLabelCapture({ date, meal: mealNow })}><Icon name="camera" /><span>{nt('Photograph a label')}</span></button>
      {aiOn && <button className="nu-tool" onClick={() => nav('/food/assistant', { state: { date } })}><Icon name="sparkles" /><span>{nt('Describe it')}</span></button>}
      <button className="nu-tool" onClick={() => openSuggest({ date, dayType })}><Icon name="lightbulb" /><span>{nt('What should I eat?')}</span></button>
    </div>

    {recent.length > 0 && <div className="nu-recent">
      <h2 className="nu-h2">{nt('Recent')}</h2>
      <div className="chips" role="group" aria-label={nt('Recent foods')}>
        {recent.map(f => <button key={f.id} className="chip" onClick={() => openQuickAdd({ date, meal: mealNow, foodId: f.id })}>{f.name}</button>)}
      </div>
    </div>}

    {fresh && shown.map(m => {
      const list = entries.filter(e => e.meal === m.id)
      return <section key={m.id} className="nu-meal" aria-labelledby={'meal-' + m.id}>
        <div className="nu-meal-head">
          <h2 id={'meal-' + m.id} className="nu-h2">{m.name}</h2>
          {list.length > 0 && <span className="muted small nu-meal-kcal">{kcalText(day.data?.byMeal?.[m.id])}</span>}
          <span style={{ flex: 1 }} />
          <button className="iconbtn" onClick={() => mealMenu(m)} aria-label={nt('{0} options', m.name)} aria-haspopup="dialog"><Icon name="more" /></button>
          <button className="iconbtn nu-add" onClick={() => add(m.id)} aria-label={nt('Add to {0}', m.name)}><Icon name="plus" /></button>
        </div>
        {list.length === 0 ? <div className="muted small nu-meal-empty">{nt('Nothing logged')}</div>
          : <ul className="nu-list nu-entries">{list.map((e, i) => <li key={e.id} className={e.groupId && list[i - 1]?.groupId === e.groupId ? 'nu-same-group' : ''}>
            <button className="nu-row" onClick={() => openEntryEdit(e, { meals, groupCount: groupSize(e) })}>
              <span className="nu-row-main">
                <span className="nu-row-title">{e.name}</span>{e.brand && <span className="muted small"> {e.brand}</span>}
                <span className="muted small nu-row-sub">{e.portionLabel}{e.estimated && <span className="nu-badge">{nt('Estimate')}</span>}</span>
              </span>
              <span className="nu-entry-nums"><b>{kcalText(e.totals)}</b><span className="muted small"><MacroLine totals={e.totals} /></span></span>
            </button>
          </li>)}</ul>}
      </section>
    })}
    {fresh && !entries.length && <p className="muted small nu-hint">{nt('Nothing logged for this day yet. Quick add takes a few seconds.')}</p>}
  </div>
}
