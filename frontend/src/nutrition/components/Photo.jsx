// A stored photo (product or label), fetched as a blob so a paired phone's token goes along.
import { useEffect, useState } from 'react'
import { photoUrl } from '../api.js'
import { nt } from '../i18n.js'

export default function Photo({ id, alt, className = '' }) {
  const [src, setSrc] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setSrc(null); setFailed(false)
    if (id) photoUrl(id).then(u => live && setSrc(u), () => live && setFailed(true))
    return () => { live = false }
  }, [id])
  if (!id) return null
  if (failed) return <div className={'nu-photo nu-photo-off ' + className}>{nt('Photo not available')}</div>
  return src ? <img className={'nu-photo ' + className} src={src} alt={alt} /> : <div className={'nu-photo ' + className} aria-busy="true" />
}
