'use node'
// PROTOTYPE. Fetching a web page a Learner asked for, without reaching their home network.
import { actionGeneric as action } from 'convex/server'; import { v } from 'convex/values'
import http from 'node:http'; import https from 'node:https'; import dns from 'node:dns'; import net from 'node:net'; import ipaddr from 'ipaddr.js'
export const isPublic = (a: string) => { try { return ipaddr.process(a).range() === 'unicast' } catch { return false } }
const bare = (h: string) => h.replace(/^\[|\]$/g, '')
const lookup = (host: string, o: any, cb: any) => dns.lookup(host, { ...o, all: true }, (e, as: any) => {
  if (e) return cb(e); if (as.some((a: any) => !isPublic(a.address))) return cb(new Error('blocked: name points at a private address'))
  o.all ? cb(null, as) : cb(null, as[0].address, as[0].family) })
export async function safeGet(url: string, hops = 5, limit = 20e6): Promise<{ status: number, url: string, body: string }> {
  const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw new Error('blocked: not http')
  if (net.isIP(bare(u.hostname)) && !isPublic(bare(u.hostname))) throw new Error('blocked: private address') // Node skips lookup for a bare IP
  const r: http.IncomingMessage = await new Promise((ok, no) => (u.protocol === 'https:' ? https : http).get(u, { lookup, agent: false, timeout: 15000, headers: { 'User-Agent': 'Mozilla/5.0' } } as any, ok).on('error', no).on('timeout', function (this: any) { this.destroy(new Error('timed out')) }))
  if (r.statusCode! >= 300 && r.statusCode! < 400 && r.headers.location) { r.destroy(); if (!hops) throw new Error('too many redirects'); return safeGet(new URL(r.headers.location, u).href, hops - 1, limit) }
  let n = 0; const parts: Buffer[] = []; for await (const c of r) { n += c.length; if (n > limit) { r.destroy(); throw new Error('too large') } parts.push(c) }
  return { status: r.statusCode!, url: u.href, body: Buffer.concat(parts).toString() }
}
const tidy = (e: any) => { const c = e?.cause ?? e; return 'ERR ' + String(c?.code ?? '') + ' ' + String(c?.message ?? c).slice(0, 90) }
export const plain = action({ args: { url: v.string() }, handler: async (_c, { url }) => { try { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); return r.status + ' ' + (await r.text()).slice(0, 60) } catch (e) { return tidy(e) } } })
export const safe = action({ args: { url: v.string() }, handler: async (_c, { url }) => { try { const r = await safeGet(url); return r.status + ' ' + r.body.slice(0, 60) } catch (e) { return tidy(e) } } })
export const key = action({ args: {}, handler: async () => (process.env.OPENROUTER_API_KEY ?? 'none').slice(0, 12) })
