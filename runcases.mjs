// PROTOTYPE: node runcases.mjs <tag> <model> <book> <designs,comma> [ids,comma] [effort]
import fs from 'node:fs'; import {concepts,thread,turn} from './engine.mjs'; import {CASES} from './cases.mjs'
const [tag,model,book,designs,ids,effort='low']=process.argv.slice(2)
const jobs=designs.split(',').flatMap(d=>CASES.filter(c=>!ids||ids==='all'||ids.split(',').includes(c.id)).map(c=>({d,c})))
const free=model.includes('/'), out=[]
async function one({d,c}){
  const concept=concepts[book].find(x=>x.id===(book==='judson'?c.j:c.h)), t=thread({design:d,model,book,concept,mode:'learner'}), code=d==='table'||d==='two'
  const n=concept.parts.length, part=c.part==null?null:c.part<0?n-1:Math.min(c.part,n-1)
  if(c.met) t.state.parts[n-1]={status:'passed'}
  if(c.q){
    const tag2=(q)=>code?`${q}\n<asked part="${part+1}">${c.e}</asked>`:q
    const {source}=await import('./prompts.mjs'), {pages}=await import('./engine.mjs')
    t.messages.push({role:'user',content:source(concept,pages(book,concept))+`\n\n[The Learner opened a Thread on "${concept.name}".]`,shown:''},{role:'assistant',content:(d==='table'?'<judge>{"check": "none needed", "kind": "other"}</judge>\n':'')+tag2(c.q)}); t.seen.push(concept.id)
    for(const [u,a] of c.hist||[]) t.messages.push({role:'user',content:u,shown:u},{role:'assistant',content:(d==='table'?'<judge>{"check":"Not correct.","kind":"wrong"}</judge>\n':'')+tag2(a)})
    t.state.open={part,root:c.q,question:c.hist?c.hist.at(-1)[1]:c.q,expects:c.e,tries:c.tries||0,helped:!!c.tries,askedWhy:false} }
  const r=await turn(t,c.say,{button:!!c.button,effort}); const s=r.reply||''
  out.push({case:c.id,design:d,say:c.say,want:c.want,ok:code&&!c.button?c.kinds.includes(r.judge?.kind):null,kind:r.judge?.kind,check:r.judge?.check,move:r.move,reply:s,raw:r.raw,error:r.error,words:s.split(/\s+/).length,questions:(s.match(/\?/g)||[]).length,calls:r.calls,open:r.state?.open})
}
const conc=free?2:8; let i=0; await Promise.all(Array.from({length:conc},async()=>{while(i<jobs.length) await one(jobs[i++])}))
fs.writeFileSync(`runs/${tag}.json`,JSON.stringify(out,null,1))
const ms=out.flatMap(o=>[o.calls.reduce((a,c)=>a+(c.ms||0),0)]).sort((a,b)=>a-b), f=out.map(o=>o.calls.at(-1)?.first).filter(Boolean).sort((a,b)=>a-b)
console.log(tag,'runs',out.length,'errors',out.filter(o=>o.error).length,'judged right',out.filter(o=>o.ok).length+'/'+out.filter(o=>o.ok!=null).length,'median ms',ms[ms.length>>1],'first text ms',f[f.length>>1],'cost',out.flatMap(o=>o.calls).reduce((a,c)=>a+(c.cost||0),0).toFixed(3))
for(const o of out.filter(o=>o.error||o.ok===false)) console.log('  !',o.design,o.case,o.kind,o.error||'')
