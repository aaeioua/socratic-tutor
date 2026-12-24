// The design under test: plain Convex text index over 200-word passages, model-written searches, at most two lookups (three requests).
import fs from 'node:fs'; import {ask} from './model.mjs'; import {toc,user,json,pool} from './ask.mjs'; import {questions} from './questions.mjs'
import {sectionOf,rrf,chunks} from './lib.mjs'; import {ConvexHttpClient} from 'convex/browser'; import {anyApi} from 'convex/server'
const cx=new ConvexHttpClient('http://127.0.0.1:3230'), text={}; for(const c of ['hl','j']) text[c]=new Map(chunks(c).map(x=>[x.k,x]))
export const off=["how do I do integration by parts","what's a tensor product","how does elliptic curve encryption work","what's a manifold","what is a functor","what does the riemann hypothesis say","how do I find the eigenvalues of a matrix","how does bayes theorem work"].map((q,i)=>({id:'x'+(i+1),kind:'off',on:'Groups',prev:'',q}))
const sys=c=>`You find passages in a textbook for a tutor. A Learner asked something, and the tutor needs the page that answers it.

Search matches exact words only: "subgroup" does not find "subgroups". It knows no synonyms and has no typo tolerance, so use the words the book itself would print.

Contents of the book:
${toc(c)}

Each reply is one JSON object and nothing else:
{"search": [1 to 3 different searches of 2 to 6 words, best first]} shows the 5 best passages. You can do this at most twice.
{"done": [1 to 3 page numbers, best first]} ends. If the book doesn't answer it, use {"done": []}.
Start with a search.`
const [,,model,set,par]=process.argv, qs=set==='off'?off:questions, file=`runs/final-${model}-${set}.json`, out=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{}
await pool(['hl','j'].flatMap(c=>qs.map(x=>[c,x])).filter(([c,x])=>!out[`${c}/${x.id}`]?.pages),+par,async([c,x])=>{ const ms=[{role:'user',content:user(x)}], shown=[], log=[]; let pages=null,cost=0,t=0,err=null
  for(let n=0;n<4&&!pages;n++){ let r; try{ r=await ask({model,system:sys(c),messages:ms}); if(r.error) throw Error(r.error) }catch(e){ err=e.message.slice(0,150); break } cost+=r.meta.cost||0; t+=r.meta.ms; const a=json(r.text); log.push(a||r.text.slice(0,200)); if(a?.done){ pages=a.done.map(Number); break }
    if(!a?.search||shown.length>=2){ ms.push({role:'assistant',content:r.text},{role:'user',content:'No searches left. Reply with {"done": [...]} now.'}); continue }
    const seen=new Set(shown.flat()), top=rrf(...await Promise.all(a.search.slice(0,3).map(async q=>(await cx.query(anyApi.s.find,{t:c+'_chunk',ix:'raw',q:String(q),n:20})).map(r=>r.k)))).filter(k=>!seen.has(k)).slice(0,5); shown.push(top)
    ms.push({role:'assistant',content:JSON.stringify(a)},{role:'user',content:(top.map(k=>`<passage page="${text[c].get(k).page}" section="${sectionOf(c,text[c].get(k).page).at(-1)}">\n${text[c].get(k).text}\n</passage>`).join('\n')||'Nothing found.')+(shown.length<2?'\n\nOne search left.':'\n\nNo searches left.')}) }
  out[`${c}/${x.id}`]={pages,shown,log,cost,ms:t,err}; fs.writeFileSync(file,JSON.stringify(out,null,1)) })
const v=Object.values(out), m=f=>v.map(f).sort((a,b)=>a-b)[v.length>>1]; console.log(model,set,v.length,'one lookup',v.filter(o=>o.shown.length===1).length,'two',v.filter(o=>o.shown.length===2).length,'none',v.filter(o=>!o.shown.length).length,'ms',m(o=>o.ms),'cost each',(v.reduce((s,o)=>s+o.cost,0)/v.length).toFixed(4),'said not in book',v.filter(o=>o.pages?.length===0).length,'errors',v.filter(o=>o.err||!o.pages).length)
