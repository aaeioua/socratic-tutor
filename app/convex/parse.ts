'use node'
import { internalActionGeneric as internalAction, anyApi } from 'convex/server'; import { v } from 'convex/values'
import { LiteParse } from '@llamaindex/liteparse'
import fs from 'node:fs'
export const run = internalAction({ args: { id: v.id('sources'), file: v.id('_storage') }, handler: async (ctx: any, { id, file }) => {
  const t0 = Date.now(), s = () => ((Date.now() - t0) / 1e3).toFixed(1) + 's', mb = () => Math.round(process.memoryUsage().rss / 1e6) + 'MB'
  try {
    await ctx.runMutation(anyApi.sources.mark, { id, status: 'reading', note: '' })
    const b = Buffer.from(await (await ctx.storage.get(file)).arrayBuffer()); const got = `${(b.length / 1e6).toFixed(0)}MB file fetched by ${s()} (${mb()})`
    const r: any = await new LiteParse({ outputFormat: 'markdown', ocrEnabled: false, quiet: true } as any).parse(b)
    const parsed = `parsed ${r.pages.length} pages by ${s()} (${mb()})`
    let batch: any[] = [], size = 0; const flush = async () => { if (batch.length) await ctx.runMutation(anyApi.sources.savePages, { id, pages: batch }); batch = []; size = 0 }
    for (const p of r.pages) { const text = p.markdown ?? p.text ?? ''; batch.push({ n: p.pageNum, text }); size += text.length; if (size > 5e5 || batch.length >= 200) await flush() }
    await flush()
    const peak = fs.readFileSync('/proc/self/status', 'utf8').match(/VmHWM:\s+(\d+)/)![1]
    await ctx.runMutation(anyApi.sources.mark, { id, status: 'ready', note: `${got}, ${parsed}, saved by ${s()}, peak ${Math.round(+peak / 1024)}MB, node ${process.version}, outline ${r.outline?.length}` })
  } catch (e: any) { await ctx.runMutation(anyApi.sources.mark, { id, status: 'failed', note: String(e?.stack ?? e).slice(0, 800) }) }
} })
