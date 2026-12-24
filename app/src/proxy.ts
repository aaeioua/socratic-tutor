import { NextRequest, NextResponse } from 'next/server'
// PROTOTYPE. One policy for every page: nothing is loaded from, or sent to, anywhere but the app.
export function proxy(req: NextRequest) {
  const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '')
  if (!process.env.PASSWORD && !['localhost', '127.0.0.1', '[::1]'].includes(host)) return new NextResponse('Set a password to open the app from another address.', { status: 403 })
  const nonce = btoa(crypto.randomUUID())
  const csp = `default-src 'none'; script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`
  const h = new Headers(req.headers); h.set('x-nonce', nonce); h.set('Content-Security-Policy', csp)
  const r = NextResponse.next({ request: { headers: h } }); r.headers.set('Content-Security-Policy', csp); r.headers.set('Referrer-Policy', 'no-referrer'); r.headers.set('X-Content-Type-Options', 'nosniff'); return r
}
