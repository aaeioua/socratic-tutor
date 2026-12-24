import { queryGeneric as query, mutationGeneric as mutation, internalMutationGeneric as internalMutation, internalActionGeneric as internalAction, anyApi } from 'convex/server'
import { v } from 'convex/values'
const me = async (ctx: any) => { const i = await ctx.auth.getUserIdentity(); if (!i) throw new Error('not signed in'); return i.subject as string }
const STALE = 8_000, FLUSH = 50
export const version = query({ args: {}, handler: async () => 'functions v5' })
export const list = query({ args: {}, handler: async (ctx: any) => { const owner = await me(ctx); return await ctx.db.query('messages').withIndex('by_owner', (q: any) => q.eq('owner', owner)).order('desc').take(20) } })
export const send = mutation({ args: { text: v.string(), model: v.string() }, handler: async (ctx: any, { text, model }) => {
  const owner = await me(ctx), row = { owner, attempt: 1, beat: Date.now(), model, log: [] as string[] }
  await ctx.db.insert('messages', { ...row, role: 'learner', text, status: 'done' })
  const id = await ctx.db.insert('messages', { ...row, role: 'tutor', text: '', status: 'writing' })
  await ctx.scheduler.runAfter(0, anyApi.thread.reply, { id, attempt: 1, prompt: text, model })
  await ctx.scheduler.runAfter(STALE, anyApi.thread.watch, { id, prompt: text, model }) // outlives a restart
  return id
} })
export const save = internalMutation({ args: { id: v.id('messages'), attempt: v.number(), text: v.string(), done: v.boolean() }, handler: async (ctx: any, a) => {
  const m = await ctx.db.get(a.id); if (!m || m.attempt !== a.attempt || m.status !== 'writing') return false
  await ctx.db.patch(a.id, { text: a.text, beat: Date.now(), ...(a.done ? { status: 'done' } : {}) }); return true
} })
// Convex doesn't retry a cut-off action, so a scheduled check does.
export const watch = internalMutation({ args: { id: v.id('messages'), prompt: v.string(), model: v.string() }, handler: async (ctx: any, a) => {
  const m = await ctx.db.get(a.id); if (!m || m.status !== 'writing') return
  if (Date.now() - m.beat > STALE) {
    const log = [...m.log, `attempt ${m.attempt} stopped after ${m.text.length} characters`]
    if (m.attempt >= 3) { await ctx.db.patch(a.id, { status: 'cut off', log }); return }
    await ctx.db.patch(a.id, { attempt: m.attempt + 1, beat: Date.now(), log })
    await ctx.scheduler.runAfter(0, anyApi.thread.reply, { id: a.id, attempt: m.attempt + 1, prompt: a.prompt, model: a.model })
  }
  await ctx.scheduler.runAfter(STALE, anyApi.thread.watch, a)
} })
export const reply = internalAction({ args: { id: v.id('messages'), attempt: v.number(), prompt: v.string(), model: v.string() }, handler: async (ctx: any, a) => {
  const r = await fetch(process.env.APP_URL + '/ask', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.BRIDGE_SECRET }, body: JSON.stringify({ model: a.model, system: 'You are a Socratic tutor. Reply in about 150 words of plain prose.', prompt: a.prompt }) })
  if (!r.ok) throw new Error('bridge ' + r.status)
  const rd = r.body!.pipeThrough(new TextDecoderStream()).getReader(); let text = '', last = 0, saves = 0
  for (;;) { const { done, value } = await rd.read(); if (done) break; text += value
    if (Date.now() - last > FLUSH) { last = Date.now(); saves++; if (!await ctx.runMutation(anyApi.thread.save, { id: a.id, attempt: a.attempt, text, done: false })) return } }
  await ctx.runMutation(anyApi.thread.save, { id: a.id, attempt: a.attempt, text, done: true }); console.log('reply saved in', saves, 'writes')
} })
