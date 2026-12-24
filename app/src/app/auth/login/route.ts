import crypto from 'node:crypto'; import { cookies, headers } from 'next/headers'; import { sign, pw } from '../../../session'
const h = (x: string) => crypto.createHash('sha256').update(x).digest()
let wrong = 0, until = 0 // one count for the whole install: there is one password and one Learner
export async function POST(req: Request) {
  const { password } = await req.json(); const wait = Math.ceil((until - Date.now()) / 1000)
  if (wait > 0) return new Response(`Too many tries. Wait ${wait} seconds.`, { status: 429 })
  if (!crypto.timingSafeEqual(h(String(password)), h(pw()))) { if (++wrong >= 5) until = Date.now() + Math.min(15 * 60, 30 * 2 ** (wrong - 5)) * 1000; return new Response('wrong password', { status: 401 }) }
  wrong = 0; const secure = (await headers()).get('x-forwarded-proto') === 'https';
  (await cookies()).set('session', await sign('session', '90d'), { httpOnly: true, sameSite: 'strict', secure, path: '/', maxAge: 90 * 86400 }); return new Response('ok')
}
