import { internalMutationGeneric as im, internalQueryGeneric as iq } from 'convex/server'; import { v } from 'convex/values'
const P = { prior: .2, learn: .1, guess: .2, slip: .1 }, GAPS = [7, 30, 90, 180], DAY = 864e5
export function replay(log: any[], parts: string[]) {
  let p = P.prior, mastered = false; const passed = new Set<string>(), due: Record<string, any> = {}
  for (const e of log) { if (e.type !== 'result') continue; const { part, outcome } = e.data; if (outcome === 'none') continue
    const ok = outcome === 'pass', post = ok ? p * (1 - P.slip) / (p * (1 - P.slip) + (1 - p) * P.guess) : p * P.slip / (p * P.slip + (1 - p) * (1 - P.guess))
    p = post + (1 - post) * P.learn; ok ? passed.add(part) : (passed.delete(part), mastered = false)
    const d = due[part] ??= { gap: 0, last: 0 }; if (ok) { if (d.last && e.at - d.last >= GAPS[d.gap] * DAY) d.gap = Math.min(3, d.gap + 1); d.last = e.at } else d.gap = 0
    if (p >= .95 && parts.every(x => passed.has(x))) mastered = true }
  return { p, status: mastered ? 'mastered' : log.length ? 'learning' : 'not started', due } }
export const concept = im({ args: { id: v.id('concepts') }, handler: async (ctx: any, a) => { const c = await ctx.db.get(a.id); const l = await ctx.db.query('log').withIndex('by_concept', (q: any) => q.eq('concept', a.id)).collect(); const r = replay(l, c.parts.map((x: any) => x.id)); await ctx.db.patch(a.id, r); return l.length } })
export const project = im({ args: { id: v.id('projects') }, handler: async (ctx: any, a) => { const l = await ctx.db.query('log').withIndex('by_project', (q: any) => q.eq('project', a.id)).collect(); const by: any = {}; for (const e of l) (by[e.concept] ??= []).push(e)
  let n = 0; for (const c of await ctx.db.query('concepts').withIndex('by_project', (q: any) => q.eq('project', a.id)).collect()) { await ctx.db.patch(c._id, replay(by[c._id] ?? [], c.parts.map((x: any) => x.id))); n++ } return { log: l.length, concepts: n } } })
export const fit = im({ args: { owner: v.string(), rounds: v.number() }, handler: async (ctx: any, a) => { const l = (await ctx.db.query('log').withIndex('by_owner', (q: any) => q.eq('owner', a.owner)).collect()).filter((e: any) => e.type === 'result' && e.data.outcome !== 'none')
  const by: any = {}; for (const e of l) (by[e.concept] ??= []).push(e.data.outcome === 'pass' ? 1 : 0); const seqs = Object.values(by) as number[][]
  let { prior: L, learn: T, guess: G, slip: S } = P
  for (let r = 0; r < a.rounds; r++) { let sL = 10, nL = 50, sT = 5, nT = 50, sG = 10, nG = 50, sS = 5, nS = 50
    for (const x of seqs) { const N = x.length, f: number[][] = [], em = (k: number, o: number) => k ? (o ? 1 - S : S) : (o ? G : 1 - G); let b = [1 - L, L]
      for (let t = 0; t < N; t++) { const q = t ? [b[0] * (1 - T), b[0] * T + b[1]] : b; const u = [q[0] * em(0, x[t]), q[1] * em(1, x[t])], z = u[0] + u[1]; b = [u[0] / z, u[1] / z]; f.push(b) }
      let B = [1, 1]; for (let t = N - 1; t >= 0; t--) { const g0 = f[t][0] * B[0], g1 = f[t][1] * B[1], z = g0 + g1, k = g1 / z; if (!t) { sL += k; nL++ } nS += k; if (!x[t]) sS += k; nG += 1 - k; if (x[t]) sG += 1 - k
        if (t) { const e0 = em(0, x[t]) * B[0], e1 = em(1, x[t]) * B[1]; const j = f[t - 1][0] * T * e1, zz = f[t - 1][0] * (1 - T) * e0 + j + f[t - 1][1] * e1; sT += j / zz; nT += f[t - 1][0] * ((1 - T) * e0 + T * e1) / zz; const m = [(1 - T) * e0 + T * e1, e1], y = m[0] + m[1]; B = [m[0] / y, m[1] / y] } } }
    L = sL / nL; T = sT / nT; G = Math.min(.4, sG / nG); S = Math.min(.3, sS / nS) }
  return { results: l.length, L, T, G, S } } })
