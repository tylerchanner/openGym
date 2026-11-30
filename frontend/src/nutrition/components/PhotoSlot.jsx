// One photo of a food (the product, or its label): shown, replaced from the camera or the library,
// or removed. The picture is shrunk to about 1280 px on the phone and uploaded at once; the food
// only points at it once saved, and FoodEdit deletes a replaced photo after a successful save.
import { useRef, useState } from 'react'
import Icon from '../../components/Icon.jsx'
import { rpc } from '../api.js'
import { nt } from '../i18n.js'
import { compressPhoto, msg } from '../util.js'
import Photo from './Photo.jsx'

export default function PhotoSlot({ kind, label, id, onChange }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const pick = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setError(null)
    try { onChange((await rpc('photos.put', { dataUrl: await compressPhoto(file), kind })).id) }
    catch (err) { setError(msg(err)) }
    setBusy(false)
  }
  return <div className="nu-photoslot">
    <div className="nu-label-text">{label}</div>
    <Photo id={id} alt={label} />
    <input ref={input} type="file" accept="image/*" hidden aria-label={label} onChange={pick} />
    <div className="nu-inline">
      <button type="button" className="btn tinted sm" disabled={busy} onClick={() => input.current?.click()}><Icon name="camera" /><span>{id ? nt('Replace') : nt('Add a photo')}</span></button>
      {id && <button type="button" className="btn plain sm" disabled={busy} onClick={() => onChange(null)}>{nt('Remove')}</button>}
    </div>
    {busy && <span className="muted small" role="status">{nt('Uploading...')}</span>}
    {error && <div className="nu-error" role="alert">{error}</div>}
  </div>
}
