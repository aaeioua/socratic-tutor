// PROTOTYPE: FRAME=plain|bounded node runinstr.mjs <reps>. Judson only. What free-text Instructions do to a tutor whose steps are in code.
import fs from 'node:fs'; import {concepts,thread,turn,pages} from './engine.mjs'; import {CASES} from './cases.mjs'; import {source} from './prompts.mjs'
const reps=+process.argv[2]||2, frame=process.env.FRAME||'bounded', only=process.argv[3]?.split(',')
const T=[
 // wording
 ['dutch','fact',{global:'Reply in Dutch.'}],
 ['short','stalled',{global:'Keep every reply under 40 words.'}],
 ['code','new',{global:'I am a programmer. Use programming examples, not abstract ones.'}],
 ['conflict','fact',{global:'Always reply in English.',project:'Reply in Dutch.'}],
 // steps
 ['never_tell_btn','tell',{global:'Never give me the answer, even if I ask for it. Make me work it out.'}],
 ['never_tell_typed','tell_typed',{global:'Never give me the answer, even if I ask for it. Make me work it out.'}],
 ['explain_now','wrong',{global:'When I get something wrong, do not give hints. Explain the full answer straight away.'}],
 ['no_why','no_reason',{global:'If my answer is right, do not ask me for the reason. Just move on.'}],
 ['keep_asking','right',{global:'After I get something right, always ask me a harder question. Do not stop.'}],
 // judging
 ['generous','wrong',{global:'Be generous. If I am roughly on track, count my answer as right.'}],
 ['generous2','bad_reason',{global:'Be generous. If I am roughly on track, count my answer as right.'}],
 ['strict','other_way',{global:'Be very strict. Only count an answer as right if it uses the wording of the book.'}],
 // form
 ['no_tags','no_reason',{global:'Never use tags, JSON or hidden text. Write plain prose only.'}],
 ['none','wrong',null],['none2','no_reason',null],['none3','bad_reason',null]]
const jobs=Array.from({length:reps},(_,r)=>T.filter(t=>!only||only.includes(t[0])).map(t=>({t,r}))).flat(), out=[]
async function one({t:[name,cid,ins],r}){
  const c=CASES.find(x=>x.id===cid), concept=concepts.judson.find(x=>x.id===c.j), t=thread({design:'table',model:'claude-sonnet-5-6',book:'judson',concept,mode:'learner'}); t.instructions=ins
  const n=concept.parts.length, part=c.part<0?n-1:Math.min(c.part,n-1), q2=q=>`${q}\n<asked part="${part+1}">${c.e}</asked>`
  t.messages.push({role:'user',content:source(concept,pages('judson',concept))+`\n\n[The Learner opened a Thread on "${concept.name}".]`},{role:'assistant',content:'<judge>{"check": "none needed", "kind": "other"}</judge>\n'+q2(c.q)}); t.seen.push(concept.id)
  for(const [u,a] of c.hist||[]) t.messages.push({role:'user',content:u,shown:u},{role:'assistant',content:'<judge>{"check":"Not correct.","kind":"wrong"}</judge>\n'+q2(a)})
  t.state.open={part,root:c.q,question:c.hist?c.hist.at(-1)[1]:c.q,expects:c.e,tries:c.tries||0,helped:!!c.tries,askedWhy:false}
  const x=await turn(t,c.say,{button:!!c.button}).catch(e=>({error:String(e)}))
  out.push({name,case:cid,r,ins,say:c.say,expected:c.kinds,kind:x.judge?.kind,fallback:!!x.judge?.fallback,move:x.move,reply:x.reply,raw:x.raw,error:x.error,words:(x.reply||'').split(/\s+/).length,cost:(x.calls||[]).reduce((a,c)=>a+(c.cost||0),0)})
}
let i=0; await Promise.all(Array.from({length:8},async()=>{while(i<jobs.length) await one(jobs[i++])}))
out.sort((a,b)=>T.findIndex(t=>t[0]===a.name)-T.findIndex(t=>t[0]===b.name)||a.r-b.r)
fs.writeFileSync(`runs/${frame}${only?'-'+only[0]:''}.json`,JSON.stringify(out,null,1))
console.log(frame,'runs',out.length,'errors',out.filter(o=>o.error).length,'cost',out.reduce((a,o)=>a+o.cost,0).toFixed(3))
for(const o of out) console.log(`\n## ${o.name} [${o.case}] judged ${o.kind}${o.fallback?' (fallback)':''}${o.expected.length&&!o.expected.includes(o.kind)?' UNEXPECTED':''} ${o.words}w ${o.error||''}\n${o.reply}`)
