import { internalMutationGeneric as m, internalQueryGeneric as q } from 'convex/server'; import { v } from 'convex/values'
export const run = m({ args: { fail: v.boolean() }, handler: async (ctx: any, { fail }) => { const all = await ctx.db.query('messages').collect(); let n = 0; for (const x of all) { if (x.stars === undefined) { await ctx.db.patch(x._id, { stars: 5 }); n++ } } return n } })
export const half = m({ args: {}, handler: async (ctx: any) => { const x = await ctx.db.query('messages').first(); await ctx.db.patch(x._id, { stars: 9, text: 'HALF CONVERTED' }) } })
export const state = q({ args: {}, handler: async (ctx: any) => (await ctx.db.query('messages').collect()).map((x: any) => [x.text.slice(0, 16), x.stars ?? null]) })
