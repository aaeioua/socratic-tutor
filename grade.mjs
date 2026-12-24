// Grades pooled pages, shuffled and without saying which method found them. Saves after every request, and stops at a plan limit.
// node grade.mjs <model> <parallel> [recheck]: "recheck" sends only pages Haiku graded 1 or 2, plus one in eight of its zeros.
import fs from 'node:fs'; import {ask} from './model.mjs'; import {json,pool,user} from './ask.mjs'; import {questions} from './questions.mjs'; import {pageText} from './lib.mjs'
const [,,model,par,recheck]=process.argv, file=`runs/grade-${model}.json`, R=JSON.parse(fs.readFileSync('runs/ranks.json')), G=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{}
const H=recheck&&JSON.parse(fs.readFileSync('runs/grade-claude-haiku-5-5.json'))
const sys=`You grade textbook pages for a search test. For each page, decide whether a tutor could answer the Learner's question from it.
2 = the page itself states or shows the answer.
1 = on the same subject, but the answer isn't there, or only a small part of it is.
0 = doesn't help.
Judge each page on its own. The text comes from a scan, so symbols may be garbled. Exercises that only ask about the subject are at most 1.
Reply with JSON only, a grade for every page: {"<page number>": <grade>, ...}`
const h=(p,q)=>(p*7919+q.charCodeAt(2)*31+q.charCodeAt(1)*17)%101, jobs=[]; let total=0
for(const b of ['hl','j']) for(const x of questions){ const s=new Set(); for(const c of b==='hl'?['hl','hv']:['j']) for(const l of Object.values(R[`${c}/${x.id}`])) if(Array.isArray(l)) l.slice(0,5).forEach(p=>s.add(+p))
  const k=`${b}/${x.id}`; G[k]??={}; const ps=[...s].filter(p=>p>0&&G[k][p]===undefined&&(!H||H[k][p]>0||h(p,x.id)%8===0)).sort((a,c)=>h(a,x.id)-h(c,x.id)||a-c); total+=ps.length; for(let i=0;i<ps.length;i+=12) jobs.push([b,x,ps.slice(i,i+12)]) }
console.log(model,'to grade',total,'in',jobs.length,'requests'); let cost=0,bad=0,stop=null
await pool(jobs,+par,async([b,x,ps])=>{ if(stop) return; try{ const r=await ask({model,system:sys,messages:[{role:'user',content:user(x)+'\n\n'+ps.map(p=>`<page n="${p}">\n${pageText(b==='hl'?'hv':'j',p)}\n</page>`).join('\n')}]}); if(r.error) throw Error(r.error); cost+=r.meta.cost||0; const d=json(r.text); if(!d) bad++; else for(const p of ps) if(d[p]!==undefined) G[`${b}/${x.id}`][p]=+d[p]; fs.writeFileSync(file,JSON.stringify(G)) }catch(e){ if(/limit/i.test(e.message)) stop=e.message; else bad++; console.log(b,x.id,e.message.slice(0,150)) } })
console.log(model,'bad',bad,'cost',cost.toFixed(2),'graded',Object.values(G).reduce((s,o)=>s+Object.keys(o).length,0),stop||'')
