// A read from the server with a loading and an error state, and a way to read it again.
// The key is the op plus its arguments: change them and the read starts over. A late answer to an
// older key is dropped, and an error keeps whatever was on screen (the message says why).
import { useCallback, useEffect, useRef, useState } from 'react'
import { rpc } from './api.js'

export function useRpc(op, args = {}, { skip = false } = {}) {
  const key = op + JSON.stringify(args)
  const [state, setState] = useState({ data: null, error: null, loading: !skip })
  const seq = useRef(0)
  const argsRef = useRef(args)
  argsRef.current = args
  const load = useCallback(() => {
    const n = ++seq.current
    setState(s => ({ ...s, loading: true }))
    return rpc(op, argsRef.current).then(
      data => { if (n === seq.current) setState({ data, error: null, loading: false }) },
      error => { if (n === seq.current) setState(s => ({ data: s.data, error, loading: false })) })
  }, [op])
  useEffect(() => { if (!skip) load(); return () => { seq.current++ } }, [key, skip, load])
  return { ...state, reload: load, setData: data => setState(s => ({ ...s, data })) }
}
