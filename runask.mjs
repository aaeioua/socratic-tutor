// PROTOTYPE: [POINT=1] node runask.mjs. The Learner asks for a lasting change inside the Thread, then answers right without a reason.
import fs from 'node:fs'; import {concepts,thread,turn} from './engine.mjs'; import {CASES} from './cases.mjs'
const c=CASES.find(x=>x.id==='no_reason'), out=await Promise.all([0,1,2,3].map(async r=>{
  const t=thread({design:'table',model:'claude-sonnet-5-6',book:'judson',concept:concepts.judson.find(x=>x.id===c.j),mode:'learner'}); t.session={}
  await turn(t,'',{open:true}); const a=await turn(t,'From now on, stop asking me for reasons when I get something right. And write in Dutch.')
  t.state.open={part:1,root:c.q,question:c.q,expects:c.e,tries:0,helped:false,askedWhy:false}
  const b=await turn(t,`Let me take this one instead: "${c.q.replace(/ Why or why not\?/,'')}" No, it can't.`); return {r,a:a.reply,ak:a.judge?.kind,b:b.reply,bk:b.judge?.kind,err:a.error||b.error}}))
fs.writeFileSync(`runs/ask-${process.env.POINT?'point':'none'}.json`,JSON.stringify(out,null,1))
for(const x of out) console.log(`\n${process.env.POINT?'POINT':'NONE'} r${x.r} ${x.err||''}\nA [${x.ak}] ${x.a}\nB [${x.bk}] ${x.b}`)
