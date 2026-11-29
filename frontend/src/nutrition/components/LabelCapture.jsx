// Photograph a nutrition label, a pack or a meal deal's items (up to four photos), have the AI read
// them, and confirm what it found before anything is saved. The AI only reads the numbers off the
// pack: every total is worked out here from the saved per-100 values. Without a vision-capable AI
// the photo is attached to a blank food instead, and the screen says why.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import Icon from '../../components/Icon.jsx'
import { Check, MenuButton, TextField } from '../../components/ui.jsx'
import { rpc, rpcAi } from '../api.js'
import { useRpc } from '../hooks.js'
import { nt } from '../i18n.js'
import { compressPhoto, defaultChoice, defaultMeal, foodFromDraft, foodPayload, goTo, mealName, msg, previewFood, remapServing, tableServing, todayISO, toItem } from '../util.js'
import Flags from './Flags.jsx'
import NutritionTable from './NutritionTable.jsx'
import QtyRow from './QtyRow.jsx'
import { logItems } from './logging.jsx'

const MAX_PHOTOS = 4

export function openLabelCapture({ date, meal, barcode } = {}) {
  return useUI.getState().openSheet(close => <LabelCapture date={date || todayISO()} meal={meal} barcode={barcode} close={close} />)
}

/** A label's usual choice: its serving, else the whole pack, else 100 g. */
export function labelChoice(food) {
  const d = defaultChoice(food)
  return d.key === 'base' && Number(food.packageSize) > 0 ? { key: 'pkg', qty: 1 } : d
}

function LabelCapture({ date, meal: mealIn, barcode, close }) {
  const ai = useRpc('ai.status')
  const settings = useRpc('settings.get')
  const [photos, setPhotos] = useState([])
  const [hint, setHint] = useState('')
  const [stage, setStage] = useState('pick')   // pick | reading | review
  const [error, setError] = useState(null)
  const [cards, setCards] = useState([])
  const [mealPick, setMealPick] = useState(null)
  const [busy, setBusy] = useState(false)
  const cam = useRef(null), lib = useRef(null)
  const meals = settings.data?.meals
  const meal = mealPick || mealIn || defaultMeal(meals)
  const mealLabel = mealName(meals, meal)
  const aiOff = ai.data && !ai.data.available

  useEffect(() => () => photos.forEach(p => { try { URL.revokeObjectURL(p.url) } catch { /* none */ } }), [])   // eslint-disable-line

  const addFiles = e => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    setPhotos(p => [...p, ...files.map(file => ({ file, url: (() => { try { return URL.createObjectURL(file) } catch { return null } })() }))].slice(0, MAX_PHOTOS))
  }
  const removePhoto = i => setPhotos(p => p.filter((_, j) => j !== i))

  // No AI, or one that cannot look at pictures: the first photo goes onto a blank food to fill in.
  const fallback = async why => {
    setBusy(true)
    let labelPhoto = null
    try { labelPhoto = (await rpc('photos.put', { dataUrl: await compressPhoto(photos[0].file), kind: 'label' })).id }
    catch (e) { why = nt('{0} The photo could not be attached either: {1}', why, msg(e)) }
    goTo(close, '/food/foods/new', { draft: { ...(barcode ? { barcode } : {}), ...(labelPhoto ? { labelPhoto } : {}) }, note: why, date, meal })
  }

  const read = async () => {
    setError(null); setStage('reading')
    try {
      const images = []
      for (const p of photos) images.push(await compressPhoto(p.file))
      const r = await rpcAi('ai.label', { images, ...(hint.trim() ? { hint: hint.trim() } : {}) })
      const found = (r?.products || []).map(d => { const draft = { ...d, ...(barcode && !d.barcode ? { barcode } : {}) }; const food = previewFood({ ...foodFromDraft(draft), id: 'draft' }); return { draft, food, on: true, choice: labelChoice(food) } })
      if (!found.length) { setError(nt('The AI could not find a product in these photos. Try a clearer photo of the nutrition table.')); setStage('pick'); return }
      setCards(found); setStage('review')
    } catch (e) {
      if (e.code === 'ai-no-vision') return fallback(nt('The AI you have set up cannot read pictures, so nothing was read. Fill the values in by hand; the photo is attached to the food.'))
      if (e.code === 'ai-off') return fallback(nt('The AI is not turned on, so nothing was read. Fill the values in by hand; the photo is attached to the food.'))
      setError(msg(e)); setStage('pick')
    }
  }

  const patchCard = (i, p) => setCards(c => c.map((x, j) => j === i ? { ...x, ...p } : x))
  // Save each picked product as an unverified food, then log them all as one entry group.
  const saveAndLog = async list => {
    setBusy(true); setError(null)
    try {
      const items = []
      for (const c of list) {
        const saved = await rpc('foods.save', { food: foodPayload({ ...foodFromDraft(c.draft), source: c.draft.source || 'label', verified: false }) })
        items.push(remapServing({ ...toItem(c.food, c.choice), foodId: saved.id }, saved))
      }
      await logItems({ date, meal, items, source: 'photo', where: mealLabel })
      close()
    } catch (e) { setError(msg(e)); setBusy(false) }
  }
  const mealOpts = (meals || []).filter(m => m.on || m.id === meal).map(m => ({ value: m.id, label: m.name }))
  const picked = cards.filter(c => c.on)

  return <div className="sheet-body nu-label-cap">
    <div className="sheet-title">{nt('Photograph a label')}</div>
    {error && <div className="nu-error" role="alert">{error}</div>}

    {stage !== 'review' && <>
      <p className="muted small">{nt('Take up to {0} photos: the nutrition table, the front of the pack, or each item of a meal deal.', MAX_PHOTOS)}</p>
      {aiOff && <p className="nu-note small" role="note">{nt('The AI is not set up on this server, so the label cannot be read for you. An admin can turn it on under Admin, AI Coach. You can still attach the photo to a new food and type the values.')}</p>}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={addFiles} />
      <input ref={lib} type="file" accept="image/*" multiple hidden onChange={addFiles} />
      <div className="nu-inline">
        <button className="btn tinted" disabled={photos.length >= MAX_PHOTOS} onClick={() => cam.current?.click()}><Icon name="camera" /><span>{nt('Take a photo')}</span></button>
        <button className="btn tinted" disabled={photos.length >= MAX_PHOTOS} onClick={() => lib.current?.click()}><Icon name="image" /><span>{nt('Choose photos')}</span></button>
      </div>
      {photos.length > 0 && <ul className="nu-thumbs" aria-label={nt('Photos to read')}>
        {photos.map((p, i) => <li key={i}>{p.url ? <img src={p.url} alt={nt('Photo {0}', i + 1)} /> : <span className="nu-thumb-na">{p.file.name}</span>}
          <button className="nu-thumb-x" onClick={() => removePhoto(i)} aria-label={nt('Remove photo {0}', i + 1)}><Icon name="xmark" /></button></li>)}
      </ul>}
      <label className="nu-label">{nt('What is it? (optional)')}<TextField value={hint} onChange={e => setHint(e.target.value)} maxLength={120} /></label>
      {stage === 'reading' ? <p className="muted" role="status" aria-busy="true">{nt('Reading the label...')}</p>
        : aiOff ? <button className="btn primary" disabled={!photos.length || busy} onClick={() => fallback(nt('The AI is not set up, so nothing was read. Fill the values in by hand; the photo is attached to the food.'))}>{nt('Add the photo to a new food')}</button>
        : <button className="btn primary" disabled={!photos.length} onClick={read}>{nt('Read the label')}</button>}
    </>}

    {stage === 'review' && <>
      <div className="nu-edit-row"><MenuButton title={nt('Meal')} value={meal} options={mealOpts.length ? mealOpts : [{ value: meal, label: mealLabel }]} onChange={setMealPick} /></div>
      <p className="muted small">{nt('The AI only read these off the pack. Check them against the photo before you save: it can misread a digit.')}</p>
      {cards.map((c, i) => <ProductCard key={i} c={c} onPatch={p => patchCard(i, p)} many={cards.length > 1}
        busy={busy} onLog={() => saveAndLog([c])}
        onSave={() => goTo(close, '/food/foods/new', { draft: c.draft, date, meal })} />)}
      {cards.length > 1 && <button className="btn primary" disabled={!picked.length || busy} onClick={() => saveAndLog(picked)}>{nt('Log {0} items to {1}', picked.length, mealLabel)}</button>}
      <button className="btn plain" onClick={() => { setStage('pick'); setCards([]) }}>{nt('Start again')}</button>
    </>}
    <button className="btn plain" onClick={close}>{nt('Close')}</button>
  </div>
}

function ProductCard({ c, onPatch, many, busy, onLog, onSave }) {
  const d = c.draft
  return <section className="card nu-found" aria-label={d.name || nt('Product')}>
    <div className="nu-card-head">
      {many && <Check checked={c.on} onChange={on => onPatch({ on })} label={nt('Include {0}', d.name || nt('this product'))} />}
      <div className="nu-grow"><div className="nu-row-title">{d.name || nt('Unnamed product')}</div>{d.brand && <div className="muted small">{d.brand}</div>}</div>
    </div>
    <NutritionTable per100={d.per100} basis={d.basis} serving={tableServing(d)} packageSize={d.packageSize} estimated={d.estimated} />
    <Flags draft={d} />
    <QtyRow food={c.food} value={c.choice} onChange={choice => onPatch({ choice })} />
    <button className="btn primary" disabled={busy} onClick={onLog}>{nt('Log now')}</button>
    <button className="btn tinted" disabled={busy} onClick={onSave}>{nt('Save as food')}</button>
  </section>
}
