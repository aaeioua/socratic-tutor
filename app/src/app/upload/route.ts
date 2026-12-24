import { cookies } from 'next/headers'; import { check } from '../../session'
// Streams the file straight to Convex, never holding it whole.
export async function POST(req: Request) {
  if (!await check((await cookies()).get('session')?.value)) return new Response(null, { status: 401 })
  const token = new URL(req.url).searchParams.get('token')
  const r = await fetch('http://convex:3210/api/storage/upload?token=' + encodeURIComponent(token ?? ''), { method: 'POST', headers: { 'Content-Type': req.headers.get('content-type') ?? 'application/octet-stream', ...(req.headers.get('content-length') ? { 'Content-Length': req.headers.get('content-length')! } : {}) }, body: req.body, duplex: 'half' } as any)
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json' } })
}
