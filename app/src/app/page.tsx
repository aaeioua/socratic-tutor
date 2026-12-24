'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ConvexReactClient, ConvexProviderWithAuth, useConvexAuth, useMutation, useQuery } from 'convex/react'; import { anyApi as api } from 'convex/server'
export default function Page() { const [c, set] = useState<ConvexReactClient | null>(null)
  useEffect(() => { set(new ConvexReactClient(location.origin + '/convex')) }, []) // the address the Learner typed, whatever it is
  return c ? <ConvexProviderWithAuth client={c} useAuth={useAppAuth}><Main /></ConvexProviderWithAuth> : null }
function useAppAuth() { const [st, set] = useState<'loading' | 'in' | 'out'>('loading')
  useEffect(() => { fetch('/auth/token').then(r => set(r.ok ? 'in' : 'out')) }, [])
  const fetchAccessToken = useCallback(async () => { const r = await fetch('/auth/token', { cache: 'no-store' }); (window as any).tokens = ((window as any).tokens ?? 0) + 1; return r.ok ? await r.text() : null }, [])
  return useMemo(() => ({ isLoading: st === 'loading', isAuthenticated: st === 'in', fetchAccessToken }), [st, fetchAccessToken]) }
function Main() { const { isLoading, isAuthenticated } = useConvexAuth(); const [err, setErr] = useState('')
  if (isLoading) return <p id="state">Connecting…</p>
  if (!isAuthenticated) return <form onSubmit={async e => { e.preventDefault(); const r = await fetch('/auth/login', { method: 'POST', body: JSON.stringify({ password: new FormData(e.currentTarget).get('p') }) }); r.ok ? location.reload() : setErr('Wrong password') }}><p id="state">Signed out</p><input name="p" type="password" placeholder="Password" style={{ fontSize: 16, padding: 8 }} /> <button style={{ fontSize: 16, padding: 8 }}>Sign in</button> <b>{err}</b></form>
  return <Thread /> }
function Thread() { const ms: any[] | undefined = useQuery(api.thread.list, {}), ss: any[] | undefined = useQuery(api.sources.list, {}), v: any = useQuery(api.thread.version, {})
  const send = useMutation(api.thread.send), uploadUrl = useMutation(api.sources.uploadUrl), add = useMutation(api.sources.add); const [model, setModel] = useState('fake'), [note, setNote] = useState('')
  const upload = async (f: File) => { setNote('uploading'); const t = Date.now(); const u = new URL(await uploadUrl({})); const r = await fetch((location.hash === '#proxy' ? '/convex' + u.pathname : '/upload') + u.search, { method: 'POST', headers: { 'Content-Type': f.type || 'application/pdf' }, body: f }); if (!r.ok) { setNote('upload failed ' + r.status + ' ' + (await r.text()).slice(0, 200)); return } const { storageId } = await r.json(); setNote(`uploaded in ${((Date.now() - t) / 1e3).toFixed(1)}s`); await add({ name: f.name.slice(0, 40), file: storageId }) }
  return <><p id="state">Signed in, {v}</p>
    <form onSubmit={e => { e.preventDefault(); const i = e.currentTarget.elements.namedItem('t') as HTMLInputElement; send({ text: i.value || 'What is a kernel?', model }); i.value = '' }}>
      <input name="t" placeholder="Ask something" style={{ fontSize: 16, padding: 8, width: '55%' }} /> <select id="model" value={model} onChange={e => setModel(e.target.value)} style={{ fontSize: 16, padding: 8 }}><option value="fake">Scripted</option><option value="claude-sonnet-5-6">Claude Pro</option></select> <button id="send" style={{ fontSize: 16, padding: 8 }}>Send</button></form>
    <p><input id="file" type="file" onChange={e => e.target.files?.[0] && upload(e.target.files[0])} /> <span id="note">{note}</span></p>
    <div id="sources">{ss?.map(s => <p key={s._id}><b>{s.name}</b>: {s.status} <small>{s.note}</small></p>)}</div>
    <div id="thread">{ms?.map(m => <div key={m._id} data-status={m.status} data-role={m.role} style={{ whiteSpace: 'pre-wrap', margin: '12px 0', padding: 12, borderRadius: 8, background: m.role === 'learner' ? '#eef' : '#f6f6f6', color: '#111' }}><small>{m.role} · {m.status}{m.log.map((l: string) => ' · ' + l)}</small><div className="t">{m.text}</div></div>)}</div></> }
