// PROTOTYPE, throwaway. Page images made by LiteParse, and page labels.
// Usage: node shots.mjs <pdf> <pages> <dpi>
import { LiteParse } from '@llamaindex/liteparse'
import fs from 'node:fs'
const [pdf, pages, dpi] = process.argv.slice(2)
const buf = fs.readFileSync(pdf)
const t = performance.now()
const r = await new LiteParse({ outputFormat: 'text', ocrEnabled: false, extractScreenshots: true, dpi: +dpi, targetPages: pages, quiet: true }).parse(buf)
const s = (performance.now() - t) / 1e3
const kb = r.screenshots.map(x => x.imageBuffer.length / 1024)
console.log(pdf.split('/').pop(), dpi + 'dpi', r.screenshots.length, 'images', s.toFixed(1) + 's', 'avg', Math.round(kb.reduce((a, b) => a + b, 0) / kb.length) + 'KB', r.screenshots[0].width + 'x' + r.screenshots[0].height, 'labels', r.pages.slice(0, 4).map(p => p.pageLabel))
