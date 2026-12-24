import { cookies } from 'next/headers'; import { sign } from '../../../session'
export async function POST(req: Request) {
  const { password } = await req.json(); if (process.env.APP_PASSWORD && password !== process.env.APP_PASSWORD) return new Response('wrong password', { status: 401 });
  (await cookies()).set('session', await sign('session', '30d'), { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 30 * 86400 }); return new Response('ok')
}
