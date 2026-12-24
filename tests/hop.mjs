// PROTOTYPE. The guard from convex/web.ts, with one stand-in "public" address (127.0.0.2) that redirects into the home network.
import fs from 'node:fs'; import http from 'node:http'
let s = fs.readFileSync('/app/convex/web.ts', 'utf8').replace("'use node'", '').replace(/import \{ actionGeneric.*\n/, '').replace(/const tidy[\s\S]*/, '')
s = s.replace('export const isPublic = (a: string) => {', "export const isPublic = (a: string) => { if (a === '127.0.0.2') return true;")
fs.writeFileSync('/app/convex/hop.mts', s); const { safeGet } = await import('/app/convex/hop.mts')
let reached = 0; http.createServer((q, r) => { reached++; r.end('HOME NETWORK PAGE') }).listen(9001, '127.0.0.1')
http.createServer((q, r) => { q.url === '/ok' ? r.end('fine') : q.url === '/loop' ? r.writeHead(302, { Location: '/loop' }).end() : q.url === '/big' ? r.end(Buffer.alloc(21e6)) : r.writeHead(302, { Location: decodeURIComponent(q.url.slice(4)) }).end() }).listen(9000, '127.0.0.2', async () => {
  for (const p of ['/ok', '/to/' + encodeURIComponent('http://127.0.0.1:9001/'), '/to/' + encodeURIComponent('http://localhost:9001/'), '/to/' + encodeURIComponent('file:///etc/passwd'), '/loop', '/big']) console.log(decodeURIComponent(p).padEnd(32), await safeGet('http://127.0.0.2:9000' + p).then(r => r.status + ' ' + r.body.slice(0, 20), e => e.message))
  console.log('home page reached', reached, 'times'); fs.unlinkSync('/app/convex/hop.mts'); process.exit(0) })
