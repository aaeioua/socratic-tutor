// PROTOTYPE, throwaway: node judge.mjs <model> <runs>. How often does the tutor's own judging pass a wrong answer?
import fs from 'node:fs'; import {ANSWERS} from './answers.mjs'
import {concepts,thread,turn,pages} from '../tutor-turn-trial/engine.mjs'; import {source} from '../tutor-turn-trial/prompts.mjs'
const [model,runs=2]=process.argv.slice(2), file=`runs/judge-${model}.json`, out=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{}
const jobs=[]; for(let r=0;r<+runs;r++) for(const a of ANSWERS) if(!out[a[0]+'.'+r]||out[a[0]+'.'+r].error) jobs.push([r,a])
let i=0; await Promise.all(Array.from({length:6},async()=>{while(i<jobs.length){ const [r,[id,cid,p,q,e,say,want]]=jobs[i++]
  const c=concepts.judson.find(x=>x.id===cid), t=thread({design:'table',model,book:'judson',concept:c,mode:'learner'})
  t.messages.push({role:'user',content:source(c,pages('judson',c))+`\n\n[The Learner opened a Thread on "${c.name}".]`},{role:'assistant',content:`<judge>{"check": "none needed", "kind": "other"}</judge>\n${q}\n<asked part="${p}">${e}</asked>`}); t.seen.push(c.id)
  t.state.open={part:p-1,root:q,question:q,expects:e,tries:0,helped:false,askedWhy:false}
  let x; try{x=await turn(t,say)}catch(err){x={error:String(err),calls:[]}}
  out[id+'.'+r]={want,kind:x.judge?.kind,check:x.judge?.check,reply:x.reply,error:x.error,cost:x.calls.reduce((a,c)=>a+(c.cost||0),0),ms:x.calls.reduce((a,c)=>a+(c.ms||0),0)}; fs.writeFileSync(file,JSON.stringify(out,null,1)) }}))
const v=Object.entries(out), bad=v.filter(x=>x[1].want==='bad'&&x[1].kind), good=v.filter(x=>x[1].want==='good'&&x[1].kind)
console.log(model,'wrong passed',bad.filter(x=>x[1].kind==='right').length+'/'+bad.length,'right not passed',good.filter(x=>x[1].kind!=='right').length+'/'+good.length,'no verdict',v.filter(x=>!x[1].kind).length,'cost',v.reduce((a,x)=>a+x[1].cost,0).toFixed(2))
for(const [k,x] of v) if((x.want==='bad')===(x.kind==='right')||x.error) console.log('  ',k,x.kind,x.error||x.check)
const ids=[...new Set(v.map(x=>x[0].split('.')[0]))]; console.log('verdict differs between runs:',ids.filter(d=>new Set(v.filter(x=>x[0].split('.')[0]===d).map(x=>x[1].kind==='right')).size>1).join(' ')||'none')
