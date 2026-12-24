import { internalMutationGeneric as im, internalActionGeneric as ia, internalQueryGeneric as iq, anyApi } from 'convex/server'; import { v } from 'convex/values'
export const insert = im({ args: { table: v.string(), rows: v.array(v.any()) }, handler: async (ctx: any, a) => { const r = []; for (const x of a.rows) r.push(await ctx.db.insert(a.table, x)); return r } })
export const uploadUrl = im({ args: {}, handler: async (ctx: any) => await ctx.storage.generateUploadUrl() })
export const count = iq({ args: { table: v.string(), cursor: v.union(v.null(), v.string()) }, handler: async (ctx: any, a) => { const r = await ctx.db.query(a.table).paginate({ cursor: a.cursor, numItems: 500 }); return { n: r.page.length, first: r.page[0], next: r.isDone ? null : r.continueCursor } } })
export const files = iq({ args: {}, handler: async (ctx: any) => { const out = []; for (const s of await ctx.db.query('sources').collect()) { const m = await ctx.db.system.get(s.file); out.push({ name: s.name, file: s.file, sha: m?.sha256, size: m?.size }) } return out } })
export const search = iq({ args: { q: v.string() }, handler: async (ctx: any, a) => (await ctx.db.query('passages').withSearchIndex('search', (q: any) => q.search('text', a.q)).take(3)).map((p: any) => p.n) })
export const storageList = iq({ args: {}, handler: async (ctx: any) => await ctx.db.system.query('_storage').collect() })
