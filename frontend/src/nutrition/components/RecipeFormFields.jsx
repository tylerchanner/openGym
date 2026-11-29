// The plain fields of the recipe editor: name, photo, servings, times, tags, method, notes.
import { useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon.jsx'
import { NumberField, Segmented, Stepper, Switch, TextArea, TextField } from '../../components/ui.jsx'
import { photoUrl, rpc } from '../api.js'
import { nt } from '../i18n.js'
import { fileToDataUrl } from '../plan-photo.js'
import { Field, fail } from '../plan-kit.jsx'

function Photo({ id, onChange }) {
  const [url, setUrl] = useState(null)
  const [busy, setBusy] = useState(false)
  const input = useRef(null)
  useEffect(() => {
    let live = true
    setUrl(null)
    if (id) photoUrl(id).then(u => { if (live) setUrl(u) }).catch(() => {})
    return () => { live = false }
  }, [id])
  const pick = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const dataUrl = await fileToDataUrl(file)
      const r = await rpc('photos.put', { dataUrl, kind: 'recipe' })
      onChange(r.id)
    } catch (err) { fail(err) } finally { setBusy(false) }
  }
  return <div className="nu-pl-photo">
    {url ? <img src={url} alt={nt('Photo of the dish')} /> : <div className="nu-pl-photo-ph muted small">{id ? nt('Loading photo...') : nt('No photo')}</div>}
    <div className="nu-pl-photo-btns">
      <input ref={input} type="file" accept="image/*" hidden onChange={pick} aria-label={nt('Choose a photo')} />
      <button className="btn sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? nt('Saving...') : id ? nt('Change photo') : nt('Add a photo')}</button>
      {id && <button className="btn sm plain" onClick={() => onChange(null)}>{nt('Remove')}</button>}
    </div>
  </div>
}

function Tags({ tags, onChange }) {
  const [text, setText] = useState('')
  const add = () => {
    const t = text.trim().toLowerCase()
    setText('')
    if (t && !tags.includes(t)) onChange([...tags, t])
  }
  return <div>
    {tags.length > 0 && <div className="chips wrap">
      {tags.map(t => <button key={t} className="chip on" aria-label={nt('Remove tag {0}', t)} onClick={() => onChange(tags.filter(x => x !== t))}>
        {t} <Icon name="xmark" />
      </button>)}
    </div>}
    <div className="nu-pl-inline">
      <TextField value={text} placeholder={nt('batch cook, high protein, freezer')} aria-label={nt('Add a tag')}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() } }} />
      <button className="btn sm" onClick={add} disabled={!text.trim()}>{nt('Add')}</button>
    </div>
  </div>
}

export function Rating({ value, onChange }) {
  return <div className="nu-pl-rating" role="group" aria-label={nt('Rating')}>
    {[1, 2, 3, 4, 5].map(n => <button key={n} className="iconbtn" aria-pressed={value === n}
      aria-label={n === 1 ? nt('1 star') : nt('{0} stars', n)} onClick={() => onChange(value === n ? null : n)}>
      <Icon name={value != null && n <= value ? 'starFill' : 'star'} />
    </button>)}
  </div>
}

export default function RecipeFormFields({ recipe, set }) {
  const mins = (k, label) => <Field label={label}>
    <NumberField className="field" nullable decimal={false} value={recipe[k]} onChange={v => set({ [k]: v })} />
  </Field>
  return <div className="nu-pl-form">
    <Field label={nt('Name')}>
      <TextField value={recipe.name} onChange={e => set({ name: e.target.value })} placeholder={nt('Chicken pasta bake')} />
    </Field>
    <Photo id={recipe.photo} onChange={photo => set({ photo })} />
    <Field label={nt('About it')}><TextArea rows={2} value={recipe.description} onChange={e => set({ description: e.target.value })} /></Field>
    <div className="nu-pl-cols">
      <Field label={nt('Servings')} group><Stepper value={recipe.servings} min={1} step={1} decimal={false} ariaLabel={nt('servings')} onChange={servings => set({ servings })} /></Field>
      {mins('prepMin', nt('Prep (min)'))}
      {mins('cookMin', nt('Cook (min)'))}
    </div>
    <Field label={nt('Difficulty')} group>
      <Segmented value={recipe.difficulty || ''} onChange={v => set({ difficulty: v || null })}
        options={[{ value: '', label: nt('Any') }, { value: 'easy', label: nt('Easy') }, { value: 'medium', label: nt('Medium') }, { value: 'hard', label: nt('Hard') }]} />
    </Field>
    <Field label={nt('Tags')} group><Tags tags={recipe.tags} onChange={tags => set({ tags })} /></Field>
    <Field label={nt('Method')}><TextArea rows={6} value={recipe.instructions} onChange={e => set({ instructions: e.target.value })} /></Field>
    <Field label={nt('Storage')} hint={nt('For example: fridge for 4 days, or freeze in portions.')}>
      <TextField value={recipe.storage} onChange={e => set({ storage: e.target.value })} />
    </Field>
    <div className="nu-pl-switches">
      <div className="nu-pl-switch"><span>{nt('Freezes well')}</span><Switch aria-label={nt('Freezes well')} checked={recipe.freezable} onChange={freezable => set({ freezable })} /></div>
      <div className="nu-pl-switch"><span>{nt('Reheats well')}</span><Switch aria-label={nt('Reheats well')} checked={recipe.reheatable} onChange={reheatable => set({ reheatable })} /></div>
    </div>
    <Field label={nt('Your rating')} group><Rating value={recipe.rating} onChange={rating => set({ rating })} /></Field>
    <Field label={nt('Notes')}><TextArea rows={2} value={recipe.notes} onChange={e => set({ notes: e.target.value })} /></Field>
    <Field label={nt('Weight of the cooked batch (g)')} hint={nt('Weigh the finished pot to log by weight and to see values per 100 g.')}>
      <NumberField className="field" nullable value={recipe.cookedWeight} onChange={cookedWeight => set({ cookedWeight })} />
    </Field>
  </div>
}
