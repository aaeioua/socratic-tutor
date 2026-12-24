import { queryGeneric as query, mutationGeneric as mutation, internalMutationGeneric as internalMutation, anyApi } from 'convex/server'
import { v } from 'convex/values'
const me = async (ctx: any) => { const i = await ctx.auth.getUserIdentity(); if (!i) throw new Error('not signed in'); return i.subject as string }
export const list = query({ args: {}, handler: async (ctx: any) => { const owner = await me(ctx); return await ctx.db.query('sources').withIndex('by_owner', (q: any) => q.eq('owner', owner)).order('desc').take(10) } })
export const uploadUrl = mutation({ args: {}, handler: async (ctx: any) => { await me(ctx); return await ctx.storage.generateUploadUrl() } })
export const add = mutation({ args: { name: v.string(), file: v.id('_storage') }, handler: async (ctx: any, a) => {
  const id = await ctx.db.insert('sources', { owner: await me(ctx), ...a, status: 'waiting', note: '' }); await ctx.scheduler.runAfter(0, anyApi.parse.run, { id, file: a.file }); return id } })
export const savePages = internalMutation({ args: { id: v.id('sources'), pages: v.array(v.object({ n: v.number(), text: v.string() })) }, handler: async (ctx: any, a) => { for (const p of a.pages) await ctx.db.insert('pages', { source: a.id, ...p }) } })
export const mark = internalMutation({ args: { id: v.id('sources'), status: v.string(), note: v.string() }, handler: async (ctx: any, { id, ...p }) => { await ctx.db.patch(id, p) } })
export const page = query({ args: { id: v.id('sources'), n: v.number() }, handler: async (ctx: any, a) => { await me(ctx); return (await ctx.db.query('pages').withIndex('by_source', (q: any) => q.eq('source', a.id).eq('n', a.n)).first())?.text } })
