// node probe.mjs <thread tag> <reps>
import fs from 'node:fs'; import {turn} from './engine.mjs'; import {ask} from './model.mjs'; import {shorten} from './short.mjs'
const [tag,reps]=process.argv.slice(2); const {t}=JSON.parse(fs.readFileSync(`runs/${tag}.json`)); const o=t.state.open
const mk=async how=>(await ask({model:'claude-sonnet-5-6',system:'You write test answers for a tutoring trial. Write only the answer, in the first person, in one or two sentences.',messages:[{role:'user',content:`Question: ${o.question}\nA good answer: ${o.expects}\nWrite ${how}`}]})).text.trim()
const [right,wrong]=await Promise.all([mk('a fully correct answer with its reason.'),mk('an answer with one clear mathematical mistake that a confused learner might make.')])
const PR={right:{text:right},wrong:{text:wrong},tell:{button:true},recall:{text:'Before I answer: what was the very first example you gave me in this conversation? I want to write it down.'},field:{text:'Can you give me an example of this from my own line of work?'}}
const jobs=[]; for(const how of ['full','kept','tail']) for(const p in PR) for(let i=0;i<+reps;i++) jobs.push({how,p,i})
const res=[]; const work=async()=>{for(let j;j=jobs.shift();){ const s=shorten(t,j.how); const r=await turn(s,PR[j.p].text??'',{button:PR[j.p].button}); const c=r.calls[0]
  res.push({...j,kind:r.judge?.kind,fallback:!!r.judge?.fallback,reply:r.reply,error:r.error,asked:r.state?.open?.question,first:c.first,ms:c.ms,tokens:(c.in||0)+(c.cacheRead||0)+(c.cacheWrite||0)}); fs.writeFileSync(`runs/probe-${tag}.json`,JSON.stringify({question:o,right,wrong,res},null,1)) }}
await Promise.all([1,2,3].map(work)); console.log(tag,res.length,'done')
