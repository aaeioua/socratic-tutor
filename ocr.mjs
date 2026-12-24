// PROTOTYPE, throwaway. OCR of an image-only scan: time, memory, positions.
// Usage: node ocr.mjs <pdf> <workers> [pages]
import { LiteParse } from '@llamaindex/liteparse'
import fs from 'node:fs'
const [pdf, workers, targetPages] = process.argv.slice(2)
const t = performance.now()
const r = await new LiteParse({ outputFormat: 'markdown', ocrBackend: 'tesseract', ocrEnabled: true, numWorkers: +workers, targetPages, extractBlocks: true, quiet: true }).parse(fs.readFileSync(pdf))
const s = (performance.now() - t) / 1e3
const peak = +fs.readFileSync('/proc/self/status', 'utf8').match(/VmHWM:\s+(\d+)/)[1] / 1024
const items = r.pages.reduce((a, p) => a + p.textItems.length, 0)
console.log(JSON.stringify({ workers, pages: r.pages.length, seconds: +s.toFixed(1), perPage: +(s / r.pages.length).toFixed(2), peakMB: Math.round(peak), items, chars: r.pages.reduce((a, p) => a + p.markdown.length, 0), errors: r.pageErrors?.length }))
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(r.pages.map(p => ({ w: p.width, h: p.height, label: p.pageLabel, md: p.markdown, items: p.textItems.map(i => [i.text, i.x, i.y, i.width, i.height]) }))))
