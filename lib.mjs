// PROTOTYPE, throwaway. Text, stemming, chunks, outline.
import fs from 'node:fs'; import path from 'node:path'; import snow from 'snowball-stemmers'
const M=path.join(import.meta.dirname,'..'), S=snow.newStemmer('english')
export const outline=b=>JSON.parse(fs.readFileSync(`${M}/concept-map-trial/text/${b}-outline.json`)).map(x=>({level:x.level,title:x.title,page:x.pageIndex+1}))
const book={hl:'hungerford',hv:'hungerford',j:'judson'}, count={hungerford:621,judson:357}
export const bookOf=c=>book[c]
// Indexes, contents and answer lists point at everything and explain nothing, so they are left out.
const skip={hungerford:p=>p<23||p>=575, judson:p=>p<13||p>=323}
export function pageText(c,p){ const b=book[c]
  const v=`${M}/parsed/hungerford-ch8/p${p}.md`
  const f=c==='hv'&&fs.existsSync(v)?v:`${M}/concept-map-trial/text/${b}/p${String(p).padStart(3,'0')}.md`
  return fs.readFileSync(f,'utf8').replace(/!\[\]\(.*?\)/g,'').replace(/<\/?su[pb]>/g,'') }
export const pagesOf=c=>Array.from({length:count[book[c]]},(_,i)=>i+1).filter(p=>!skip[book[c]](p))
export function sectionOf(c,p){ const o=outline(book[c]).filter(x=>x.page<=p); const out=[]; let lv=99
  for(const x of o.reverse()) if(x.level<lv){ out.unshift(x.title.replace(/\*$/,'')); lv=x.level } return out }
const STOP=new Set("a an the is are was were be been being am do does did doing have has had having i me my you your we our he she it its they them their this that these those there here what which who whom whose when where why how and or but if then than so as at by for from in into of off on onto out over to up with without about again all any both each few more most other some such no nor not only own same too very can could will would shall should may might must just don doesn didn isn aren wasn weren won t s d ll m re ve wait get got getting go actually really thing things stuff way like say said tell show know want call called whats im cant dont let one two again right still even".split(' '))
export const words=t=>t.toLowerCase().replace(/\\(mathbb|mathcal|mathbf|text|overline|left|right|frac|begin|end)\b/g,' ').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[’']s\b/g,'').match(/[a-z0-9]+/g)||[]
export const stemText=t=>words(t).map(w=>S.stem(w)).join(' ')
export function stemQuery(t){ let w=words(t).filter(x=>!STOP.has(x)); if(!w.length) w=words(t); return [...new Set(w.map(x=>S.stem(x)))].slice(0,16).join(' ') }
export function chunks(c,size=200,over=40){ const out=[]
  for(const p of pagesOf(c)){ const w=pageText(c,p).split(/\s+/).filter(Boolean); if(w.length<15) continue
    for(let i=0,n=0;i<w.length;i+=size-over,n++){ out.push({page:p,k:`${p}.${n}`,text:w.slice(i,i+size).join(' ')}); if(i+size>=w.length) break } }
  return out }
export const CORPORA=['hl','hv','j']
export const rrf=(...lists)=>{ const s=new Map(); for(const l of lists) l.forEach((p,i)=>s.set(p,(s.get(p)||0)+1/(60+i))); return [...s].sort((a,b)=>b[1]-a[1]).map(x=>x[0]) }
export const uniq=l=>[...new Set(l)]
