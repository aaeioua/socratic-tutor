import fs from 'node:fs'; import { cookies } from 'next/headers'; import { check } from '../../../session'
// PROTOTYPE. The app hands the key to Convex as a variable. It is in no table, so in no backup.
export async function POST(req: Request) {
  if (!await check((await cookies()).get('session')?.value)) return new Response(null, { status: 401 })
  const r = await fetch('http://convex:3210/api/update_environment_variables', { method: 'POST', headers: { Authorization: 'Convex ' + fs.readFileSync('/keys/admin_key', 'utf8').trim(), 'Content-Type': 'application/json' }, body: JSON.stringify({ changes: [{ name: 'OPENROUTER_API_KEY', value: (await req.json()).key }] }) })
  return new Response(await r.text(), { status: r.status })
}
