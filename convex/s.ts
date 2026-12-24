import { queryGeneric as query, mutationGeneric as mutation } from 'convex/server'; import { v } from 'convex/values'
export const add = mutation({ args: { t: v.string(), rows: v.array(v.any()) }, handler: async (ctx: any, a) => { for (const r of a.rows) await ctx.db.insert(a.t, r) } })
export const clear = mutation({ args: { t: v.string() }, handler: async (ctx: any, a) => { const r = await ctx.db.query(a.t).take(1500); for (const x of r) await ctx.db.delete(x._id); return r.length } })
export const find = query({ args: { t: v.string(), ix: v.string(), q: v.string(), n: v.number() }, handler: async (ctx: any, a) => (await ctx.db.query(a.t).withSearchIndex(a.ix, (q: any) => q.search(a.ix, a.q)).take(a.n)).map((r: any) => ({ page: r.page, k: r.k })) })
