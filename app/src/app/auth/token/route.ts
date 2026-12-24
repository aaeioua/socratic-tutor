import { cookies } from 'next/headers'; import { check, sign } from '../../../session'
export const dynamic = 'force-dynamic'
export async function GET() { if (!await check((await cookies()).get('session')?.value)) return new Response(null, { status: 401 }); return new Response(await sign('tutor', '2m')) }
