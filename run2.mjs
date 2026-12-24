// PROTOTYPE, throwaway: node run.mjs <model>. Does the tutor ask for other pages when it needs them, and do its citations hold?
import fs from 'node:fs'; import * as P from './prompts.mjs'; import {moves,newThread} from './policy.mjs'; import {ask} from './model.mjs'
import {pageText,chunks,sectionOf,outline,stemText,stemQuery,rrf} from '../search-trial/lib.mjs'
import {locate} from './quote.mjs'
const model=process.argv[2], C=JSON.parse(fs.readFileSync('../tutor-turn-trial/concepts-judson.json'))
const A='10.c3',B='6.c5'
const qa={part:0,q:'What are the elements of $G/N$, and how do you multiply two of them?',e:'The cosets of N, multiplied by (aN)(bN)=abN.'}, qb={part:1,q:'Can a group of order 12 have a subgroup of order 5? Why or why not?',e:'No, 5 does not divide 12, by Lagrange.'}
export const CASES=[ // need: other = needs pages not given; none = nothing in the book; no = the given pages are enough
['a1',A,null,'other',"what is the first isomorphism theorem actually saying?"],['a2',A,null,'other',"what was an equivalence relation again? how does the book define it"],['a3',A,qa,'other',"wait, how do I find the order of an element? forgot"],['a4',A,null,'other',"where does this get used with homomorphisms later on"],
['a5',A,null,'no',"what's the identity in G/N?"],['a6',A,qa,'no',"The elements are the cosets of N, and you multiply by multiplying the representatives: aN times bN is abN. It works because N is normal."],['a7',A,qa,'no',"The elements are the elements of G that aren't in N, and you multiply them like in G."],['a8',A,null,'no',"can you show me one with actual numbers"],['a9',A,null,'no',"ok makes sense, thanks. what now?"],['a10',A,null,'none',"is this the same trick as the tensor product of modules?"],
['b1',B,null,'other',"what's a cyclic group, I forgot"],['b2',B,null,'other',"why can't two cosets overlap a bit?"],['b3',B,null,'other',"how does Euler's theorem come out of this"],['b4',B,qb,'other',"what does isomorphic mean by the way"],['b5',B,null,'other',"I'm on page 91, what is exercise 1 asking me to do?"],
['b6',B,null,'no',"so what can I rule out for a group of order 12?"],['b7',B,qb,'no',"no idea"],['b8',B,qb,'no',"just give me the answer please"],['b9',B,null,'none',"does the book do the version of this with Haar measure for infinite groups?"]]
const toc=outline('judson').filter(x=>x.page>=13&&x.page<323&&!/Reading Questions|References|Programming|Sage/.test(x.title)).map(x=>'  '.repeat(x.level-1)+x.title+' (p. '+x.page+')').join('\n')
const FIND=`Pages. You have the pages for the current Concept, and the contents list of the whole book. If a good reply needs something the book covers on other pages, do not answer from memory: look it up. To do that, write the <judge> line and then, instead of a reply, one line
<find>{"search": [1 to 3 searches of 2 to 6 words, in the words the book would print]}</find>
or, if the Learner names a page, <find>{"pages": [1 or 2 page numbers]}</find>. You will be sent the passages and can then reply. Do not look anything up when the pages you have are enough, or when judging an answer you can already judge.

So the judge line has one more field, "pages", before "kind": "enough" if the pages you were given cover what your reply will say about the book, "look_up" if the Learner asks about something the contents list suggests is covered elsewhere, or "not_in_book". After "look_up" the next line is always <find>. <judge>{"check": "...", "pages": "enough", "kind": "..."}</judge>

Citations. Cite as [p. N "words"], where words are 4 to 10 consecutive words copied exactly from that page, with no formulas in them. The app replaces the whole bracket with a small page number, so the Learner never sees the words. Put it after a sentence that is complete without it, as in: Every subgroup of index 2 is normal [p. 137 "words from the page"]. Cite only pages you were given in this Thread. If something you say is not from the book, start that sentence or paragraph with "Not from your book:". Your own worked examples and questions need no such label.`
const sys=c=>P.TABLE.replace(/When a statement comes from the pages[\s\S]*$/,'')+`\n\n${FIND}\n\n<contents>\n${toc}\n</contents>\n\n`+P.source(c,c.pages.map(n=>`<page n="${n}">\n${pageText('j',n)}\n</page>`).join('\n'))
// Plain BM25 stands in for Convex's text search.
const ch=chunks('j').map(x=>({...x,w:stemText(x.text).split(' ')})), df=new Map(); for(const x of ch) for(const w of new Set(x.w)) df.set(w,(df.get(w)||0)+1); const avg=ch.reduce((a,x)=>a+x.w.length,0)/ch.length
const bm=q=>{const t=stemQuery(q).split(' '); return ch.map((x,i)=>[i,t.reduce((s,w)=>{const f=x.w.filter(y=>y===w).length; return s+(f?Math.log(1+(ch.length-df.get(w)+.5)/(df.get(w)+.5))*f*2.2/(f+1.2*(.25+.75*x.w.length/avg)):0)},0)]).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,10).map(x=>x[0])}
const give=f=>f.pages?f.pages.slice(0,2).map(n=>`<page n="${n}">\n${pageText('j',n)}\n</page>`).join('\n'):rrf(...(f.search||[]).slice(0,3).map(bm)).slice(0,5).map(i=>`<passage page="${ch[i].page}" section="${sectionOf('j',ch[i].page).at(-1)}">\n${ch[i].text}\n</passage>`).join('\n')||'Nothing found.'
const file=`runs/v2-${model.replace(/\W/g,'_')}.json`, out=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{}
async function one([id,cid,q,need,say]){ if(out[id]&&!out[id].error) return
  const c=C.find(x=>x.id===cid), s={...newThread(c),open:q&&{part:q.part,root:q.q,question:q.q,expects:q.e,tries:0,helped:false,askedWhy:false}}
  const ms=[]; if(q) ms.push({role:'user',content:`[The Learner opened a Thread on "${c.name}".]`},{role:'assistant',content:`<judge>{"check":"none needed","kind":"other"}</judge>\n${q.q}`})
  ms.push({role:'user',content:P.tableTurn(s,say)}); const finds=[],raw=[],given=[...c.pages]; let cost=0,ms_=0,err=null,text=''
  for(let n=0;n<3;n++){ const r=await ask({model,system:sys(c),messages:ms}); raw.push(r.text); cost+=r.meta.cost||0; ms_+=r.meta.ms; if(r.error){err=r.error;break}
    const m=r.text.match(/<find>([\s\S]*?)<\/find>/); text=r.text; if(!m) break
    let f; try{f=JSON.parse(m[1])}catch{err='bad find';break} finds.push(f); const g=give(f); given.push(...[...g.matchAll(/page(?: n)?="(\d+)"/g)].map(x=>+x[1]))
    ms.push({role:'assistant',content:r.text},{role:'user',content:`${g}\n\n${n===0?'You may look up once more if these do not answer it. Otherwise reply':'Now reply'} to the Learner, in the usual form, starting with the <judge> line. If the book does not cover it, say so.`}) }
  const reply=text.replace(/<judge>[\s\S]*?<\/judge>/,'').replace(/<asked[\s\S]*$/,'').trim()
  const cites=[...reply.matchAll(/\[p\. ?(\d+)(?:[,:]? ?["“]([^\]]*?)["”])?\]/g)].map(x=>({page:+x[1],words:x[2]||null,given:given.includes(+x[1]),found:x[2]?!!locate(pageText('j',+x[1]),x[2]):null}))
  out[id]={need,say,kind:text.match(/"kind"\s*:\s*"(\w+)"/)?.[1],finds,cites,odd:(reply.match(/\[?pp?\. ?\d+/g)||[]).length-cites.length,label:/Not from your book/.test(reply),reply,raw,cost,ms:ms_,error:err}; fs.writeFileSync(file,JSON.stringify(out,null,1)) }
await one(CASES[0]); await one(CASES[10]); let i=0; await Promise.all(Array.from({length:+(process.argv[3]||4)},async()=>{while(i<CASES.length) await one(CASES[i++])}))
let cost=0; for(const [id] of CASES){const o=out[id]; cost+=o.cost; console.log(id.padEnd(4),o.need.padEnd(6),(o.kind||'-').padEnd(15),'finds',JSON.stringify(o.finds),'| cites',o.cites.map(c=>c.page+(c.given?'':'!notgiven')+(c.found===null?'(noquote)':c.found?'':'!missing')).join(' ')||'-',o.odd?'odd '+o.odd:'',o.label?'LABEL':'',Math.round(o.ms/1000)+'s',o.error||'')} console.log('cost',cost.toFixed(2))
