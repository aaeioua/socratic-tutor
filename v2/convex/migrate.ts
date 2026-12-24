import { internalMutationGeneric as im } from 'convex/server'; import { v } from 'convex/values'
export const step = im({ args: { cursor: v.union(v.null(), v.string()), stopAt: v.optional(v.number()) }, handler: async (ctx: any, a) => {
  const meta = await ctx.db.query('meta').first(); if (meta.dataVersion >= 2) return { done: true, already: true }
  const r = await ctx.db.query('messages').paginate({ cursor: meta.cursor ?? null, numItems: 500 }); for (const m of r.page) await ctx.db.patch(m._id, { words: m.shown.split(' ').length })
  if (!r.isDone) { await ctx.db.patch(meta._id, { cursor: r.continueCursor }); return { done: false } }
  for (const p of await ctx.db.query('projects').collect()) await ctx.db.patch(p._id, { archived: false }); await ctx.db.patch(meta._id, { dataVersion: 2, cursor: undefined }); return { done: true } } })
