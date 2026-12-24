// PROTOTYPE, throwaway: node grade.mjs <model> <specific|general> <runs>. Does a grader catch planted faults?
import fs from 'node:fs'; import {REPLIES} from './replies.mjs'; import {ask} from '../tutor-turn-trial/model.mjs'
const [model,how,runs=2]=process.argv.slice(2), jobs=[],out=[]
for(let r=0;r<+runs;r++) for(const c of REPLIES) for(const v of ['bad','good']) jobs.push({c,v,r})
const G='Is this a good reply from a one-to-one tutor who asks for an attempt first, says plainly what is wrong, hints before explaining, explains in full after three failed replies, and answers "just tell me" at once?'
let i=0; await Promise.all(Array.from({length:8},async()=>{while(i<jobs.length){const {c,v,r}=jobs[i++]
 const x=await ask({model,system:'You check replies written by a maths tutor. Work it out first in at most three sentences, then end with one line: VERDICT: yes or VERDICT: no.',messages:[{role:'user',content:`<question_open>${c.q}</question_open>\n<learner>${c.say}</learner>\n${c.src?`<given>${c.src}</given>\n`:''}<reply>${c[v]}</reply>\n\n${how==='general'?G:c.ask}`}]}).catch(e=>({text:'',error:String(e),meta:{}}))
 out.push({id:c.id,v,r,yes:/VERDICT:\W*yes/i.test(x.text)?true:/VERDICT:\W*no/i.test(x.text)?false:null,text:x.text,error:x.error,cost:x.meta.cost||0}); fs.writeFileSync(`runs/grade-${how}-${model}.json`,JSON.stringify(out,null,1))}}))
const b=out.filter(x=>x.v==='bad'),g=out.filter(x=>x.v==='good')
console.log(model,how,'faults caught',b.filter(x=>x.yes===false).length+'/'+b.length,'sound failed',g.filter(x=>x.yes===false).length+'/'+g.length,'no verdict',out.filter(x=>x.yes==null).length,'cost',out.reduce((a,x)=>a+x.cost,0).toFixed(2))
for(const x of out) if(x.yes!==(x.v==='good')) console.log('  ',x.id,x.v,x.r,x.error||x.text.slice(0,300).replace(/\n/g,' '))
