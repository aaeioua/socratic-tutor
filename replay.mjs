// PROTOTYPE: replay the Learner's own opening messages, to check that an exercise survives "Where do I even start?".
import fs from 'node:fs'; import {concepts,thread,turn} from './engine.mjs'
const c=concepts.hungerford.find(x=>x.id==='c1'), run=async(mode,says)=>{const t=thread({design:'table',model:'claude-sonnet-5-6',book:'hungerford',concept:c,mode});t.session={};const rows=[];for(const s of says){const r=await turn(t,s.open||s.button?'':s,typeof s==='object'?s:{});rows.push({say:s,reply:r.reply,error:r.error,kind:r.judge?.kind,fallback:!!r.judge?.fallback,ms:r.calls.reduce((a,x)=>a+x.ms,0),open:r.state?.open})}return{mode,rows,log:t.state.log}}
const L=['What are right cosets?','Give me an exercise','Where do I even start?']
const out=await Promise.all([run('learner',L),run('learner',L),run('learner',L),run('tutor',[{open:true},"I don't know"])])
fs.writeFileSync('runs/replay.json',JSON.stringify(out,null,1)); for(const o of out){console.log('=====',o.mode);for(const r of o.rows.slice(-2))console.log('\nLEARNER',JSON.stringify(r.say),r.kind,r.ms,r.fallback?'FALLBACK':'',r.error??'','\nTUTOR',r.reply)}
