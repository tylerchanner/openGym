// The only place the Food area talks to the server (docs/nutrition/API.md). One RPC route, the
// session the rest of openGym uses, and photos fetched as blobs so a paired phone's bearer
// token goes with them (an <img src> could not carry it).
import { api, apiBlob, remoteAuth } from '../lib/api.js'
import { MOBILE } from '../lib/mobile.js'

/** False on a phone app running without a server: nutrition lives on the server only. */
export const nutritionReachable = () => !MOBILE || !!remoteAuth()

/** Whether to show the Food area: the server says it serves nutrition (GET /api/config, signed in). */
export const nutritionOn = config => !!config?.nutrition?.on && nutritionReachable()

/** One operation. Resolves to `data`; rejects with the server's own sentence as the message. */
export async function rpc(op, args = {}, { timeout } = {}) {
  const r = await api('/api/nutrition/rpc', { method: 'POST', body: JSON.stringify({ op, args }), ...(timeout ? { timeout } : {}) })
  return r?.data
}

// AI calls read photos and wait for a model: give them longer than a plain write.
export const rpcAi = (op, args) => rpc(op, args, { timeout: 120000 })

const photoCache = new Map()
/** An object URL for a stored photo, cached for the session. */
export async function photoUrl(id) {
  if (!id) return null
  if (!photoCache.has(id)) {
    photoCache.set(id, apiBlob('/api/nutrition/photo?id=' + encodeURIComponent(id)).then(b => URL.createObjectURL(b)).catch(e => { photoCache.delete(id); throw e }))
  }
  return photoCache.get(id)
}

/** A download (export, backup) the browser saves. */
export async function download(path, filename) {
  const blob = await apiBlob(path)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
