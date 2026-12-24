// PROTOTYPE, throwaway. Reads an EPUB into chapters of Markdown blocks with anchors. No Pandoc.
// Usage: node epub.mjs <book.epub> <out dir>
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { DOMParser, parseHTML } from 'linkedom'
import { MathMLToLaTeX } from 'mathml-to-latex'

const [file, dir] = process.argv.slice(2)
const t0 = performance.now()
const zip = unzipSync(fs.readFileSync(file))
const text = n => strFromU8(zip[n])
const xml = s => new DOMParser().parseFromString(s, 'text/xml')
const VOID = /<(title|script|style|a|div|span|p|td|i|b|em)(\s[^<>]*)?\/>/g
const html = s => parseHTML(s
  .replace(/^\s*<\?xml[^>]*\?>/, '')
  .replace(/<!DOCTYPE[^>]*>/i, '')
  .replace(VOID, (_, t, a) => `<${t}${a || ''}></${t}>`)
  .replace(/<(\/?)m:/g, '<$1')).document

const opfName = xml(text('META-INF/container.xml')).querySelector('rootfile').getAttribute('full-path')
const abs = (from, h) => path.posix.normalize(path.posix.join(path.posix.dirname(from), decodeURIComponent(h.split('#')[0])))
const opf = xml(text(opfName))
const items = {}
for (const i of opf.querySelectorAll('manifest item')) items[i.getAttribute('id')] = { href: abs(opfName, i.getAttribute('href')), props: i.getAttribute('properties') || '' }
const spine = [...opf.querySelectorAll('spine itemref')].map(i => items[i.getAttribute('idref')])

const outline = []
const nav = Object.values(items).find(i => /\bnav\b/.test(i.props))
if (nav) {
  const d = html(text(nav.href))
  const toc = [...d.querySelectorAll('nav')].find(n => /toc/.test(n.getAttribute('epub:type') || '')) || d.querySelector('nav')
  const walk = (ol, level) => {
    for (const li of ol.children) {
      const a = [...li.children].find(c => /^(A|SPAN)$/i.test(c.tagName))
      const h = a?.getAttribute('href')
      if (a) outline.push({ level, title: a.textContent.replace(/\s+/g, ' ').trim(), file: h ? abs(nav.href, h) : null, anchor: h?.split('#')[1] ?? null })
      const sub = [...li.children].find(c => /^OL$/i.test(c.tagName))
      if (sub) walk(sub, level + 1)
    }
  }
  const ol = toc?.querySelector('ol')
  if (ol) walk(ol, 1)
}

const st = { math: 0, mathFail: 0, imgAlt: 0, imgNoAlt: 0, blocks: 0, anchored: 0 }
const fails = new Map(), formulas = []
const BLOCK = new Set('P DIV SECTION ARTICLE H1 H2 H3 H4 H5 H6 UL OL LI TABLE TR BLOCKQUOTE PRE FIGURE FIGCAPTION DL DT DD HEADER FOOTER ASIDE NAV BODY MAIN HR'.split(' '))

function inline(n) {
  if (n.nodeType === 3) return n.textContent
  if (n.nodeType !== 1) return ''
  const T = n.tagName.toUpperCase()
  if (T === 'MATH') {
    st.math++
    let s = n.querySelector('annotation[encoding="application/x-tex"]')?.textContent
    if (!s) try { s = MathMLToLaTeX.convert(n.outerHTML) } catch (e) {
      st.mathFail++
      const k = e.message.slice(0, 60)
      fails.set(k, (fails.get(k) || 0) + 1)
      s = n.getAttribute('alttext') || n.textContent
    }
    formulas.push(s); return n.getAttribute('display') === 'block' ? `$$${s}$$` : `$${s}$`
  }
  if (T === 'IMG') {
    const a = (n.getAttribute('alt') || '').trim()
    a ? st.imgAlt++ : st.imgNoAlt++
    return a ? ` ${a} ` : '[image]'
  }
  if (T === 'SVG' || T === 'SCRIPT' || T === 'STYLE') return ''
  if (T === 'BR') return '\n'
  return [...n.childNodes].map(inline).join('')
}

const out = []
let anchor = null, cur
function push(s, T) {
  s = T === 'TABLE' || T === 'PRE' ? s : s.replace(/\s+/g, ' ').trim()
  if (!s) return
  st.blocks++
  if (anchor) st.anchored++
  cur.blocks.push({ anchor, kind: T, text: /^H\d$/.test(T) ? '#'.repeat(+T[1]) + ' ' + s : s })
}
function block(n) {
  if (n.nodeType === 3) { if (n.textContent.trim()) push(n.textContent, 'P'); return }
  if (n.nodeType !== 1) return
  const T = n.tagName.toUpperCase()
  if (n.getAttribute('id')) anchor = n.getAttribute('id')
  if (T === 'TABLE') {
    push([...n.querySelectorAll('tr')].map(r => '| ' + [...r.children].map(c => inline(c).trim().replace(/\s+/g, ' ')).join(' | ') + ' |').join('\n'), T)
    return
  }
  if ([...n.children].some(c => BLOCK.has(c.tagName.toUpperCase()))) for (const c of n.childNodes) block(c)
  else push(inline(n), T)
}
for (const s of spine) {
  if (!s || !zip[s.href]) continue
  cur = { file: s.href, blocks: [] }
  anchor = null
  const d = html(text(s.href))
  block(d.body || d.documentElement)
  out.push(cur)
}

const known = new Set(out.map(o => o.file))
const chars = out.reduce((a, c) => a + c.blocks.reduce((x, b) => x + b.text.length, 0), 0)
console.log(path.basename(dir), ((performance.now() - t0) / 1e3).toFixed(1) + 's', Math.round(process.memoryUsage().rss / 1e6) + 'MB', JSON.stringify({ files: out.length, chars, outline: outline.length, levels: Math.max(0, ...outline.map(o => o.level)), missingTargets: outline.filter(o => o.file && !known.has(o.file)).length, ...st }), [...fails].slice(0, 3))
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'book.md'), out.map(c => `<!-- ${c.file} -->\n` + c.blocks.map(b => b.text).join('\n\n')).join('\n\n'))
fs.writeFileSync(path.join(dir, 'outline.json'), JSON.stringify(outline, null, 1))
fs.writeFileSync(path.join(dir, 'formulas.json'), JSON.stringify(formulas))
