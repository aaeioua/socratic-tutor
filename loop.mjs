// The model searches, sees snippets, and may search again or read a page, up to 5 requests. One JSON action a request.
import fs from 'node:fs'; import {ask} from './model.mjs'; import {toc,user,json,pool} from './ask.mjs'; import {questions} from './questions.mjs'
import {pageText,sectionOf,stemQuery,stemText,rrf} from './lib.mjs'; import {topK} from './kw.mjs'
const MAX=5, sys=c=>`You find passages in a textbook for a tutor. A Learner asked something, and the tutor needs the page that answers it.

Search matches exact words, ignoring endings such as -s or -ing. It knows no synonyms and has no typo tolerance, so use the words the book itself would print.

Contents of the book:
${toc(c)}

Each reply is one JSON object and nothing else:
{"search": [1 to 3 searches of 2 to 6 words]} shows the best 6 pages with a snippet of each.
{"read": [1 or 2 page numbers]} shows whole pages.
{"done": [1 to 3 page numbers, best first]} ends. If nothing in the book answers it, use {"done": []}.
You have ${MAX} replies in all, so finish as soon as you are fairly sure.`
export function snippet(c,p,qs){ const w=pageText(c,p).split(/\s+/), want=new Set(qs.flatMap(q=>stemQuery(q).split(' '))); const hit=w.map(x=>stemText(x).split(' ').some(s=>want.has(s))?1:0); let best=0,at=0
  for(let i=0;i<w.length;i+=10){ const s=hit.slice(i,i+45).reduce((a,b)=>a+b,0); if(s>best){best=s;at=i} } return w.slice(at,at+45).join(' ') }
const [,,model,cs,par]=process.argv, file=`runs/loop-${model}-${cs}.json`, out=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{}
const todo=cs.split(',').flatMap(c=>questions.map(x=>[c,x])).filter(([c,x])=>!out[`${c}/${x.id}`]?.pages)
await pool(todo,+par,async([c,x])=>{ const ms=[{role:'user',content:user(x)}], log=[]; let pages=null,cost=0,t=0,seen=[],inTok=0
  for(let n=1;n<=MAX&&!pages;n++){ const r=await ask({model,system:sys(c),messages:ms}); cost+=r.meta.cost||0; t+=r.meta.ms; inTok+=(r.meta.in||0)+(r.meta.cacheRead||0)+(r.meta.cacheWrite||0); const a=json(r.text); log.push(a||r.error||r.text.slice(0,200)); if(!a){ if(r.error) break; ms.push({role:'assistant',content:r.text},{role:'user',content:'Reply with one JSON object only.'}); continue }
    if(a.done){ pages=a.done; break }
    let res=''; if(a.search){ const top=rrf(...await Promise.all(a.search.slice(0,3).map(q=>topK(c,q,10)))).slice(0,6); seen.push(...top); res=top.map(p=>`p. ${p} [${sectionOf(c,p).at(-1)}] …${snippet(c,p,a.search)}…`).join('\n\n')||'No page matches.' }
    else if(a.read) res=a.read.slice(0,2).map(p=>`<page n="${p}">\n${pageText(c,p)}\n</page>`).join('\n')
    ms.push({role:'assistant',content:JSON.stringify(a)},{role:'user',content:res+`\n\n${MAX-n} replies left.`}) }
  out[`${c}/${x.id}`]={pages,log,requests:log.length,cost,ms:t,inTok,seen} })
fs.writeFileSync(file,JSON.stringify(out,null,1)); const v=Object.values(out); const m=f=>v.map(f).sort((a,b)=>a-b)[v.length>>1]
console.log(model,cs,v.length,'median requests',m(o=>o.requests),'ms',m(o=>o.ms),'cost',v.reduce((s,o)=>s+o.cost,0).toFixed(2),'unfinished',v.filter(o=>!o.pages).length,'gave up',v.filter(o=>o.pages?.length===0).length)
