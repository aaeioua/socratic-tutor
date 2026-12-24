'use node'
import { internalActionGeneric as internalAction, anyApi } from 'convex/server'; import { v } from 'convex/values'
import { LiteParse } from '@llamaindex/liteparse'
import fs from 'node:fs'
export const run = internalAction({ args: { id: v.id('sources'), file: v.id('_storage') }, handler: async (ctx: any, { id, file }) => {
  const t0 = Date.now(), s = () => ((Date.now() - t0) / 1e3).toFixed(1) + 's'
  try {
    const b = Buffer.from(await (await ctx.storage.get(file)).arrayBuffer())
    const r: any = await new LiteParse({ outputFormat: 'markdown', ocrEnabled: true, ocrBackend: 'tesseract', numWorkers: 4, quiet: true } as any).parse(b)
    const peak = fs.readFileSync('/proc/self/status', 'utf8').match(/VmHWM:\s+(\d+)/)![1]
    const items = r.pages.reduce((a: number, p: any) => a + p.textItems.length, 0)
    await ctx.runMutation(anyApi.sources.mark, { id, status: 'ready', note: `OCR ${r.pages.length} pages, ${items} placed words or lines, ${r.pages.reduce((a: number, p: any) => a + p.markdown.length, 0)} chars by ${s()}, peak ${Math.round(+peak / 1024)}MB, HOME ${process.env.HOME}` })
  } catch (e: any) { await ctx.runMutation(anyApi.sources.mark, { id, status: 'failed', note: s() + ' ' + String(e?.stack ?? e).slice(0, 800) }) }
} })
