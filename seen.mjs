// PROTOTYPE: when does the Learner first see words, given that the hidden judge line comes first?
import {concepts,thread,turn} from './engine.mjs'
const go=async(design,id,say)=>{const t=thread({design,model:'claude-sonnet-5-6',book:'hungerford',concept:concepts.hungerford.find(c=>c.id===id),mode:'learner'});t.session={};const t1=[];for(const s of say){const t0=Date.now();let v=null;const r=await turn(t,s,{onText:x=>{if(x&&v==null)v=Date.now()-t0}});t1.push([v,r.calls.at(-1).first,Date.now()-t0])}return t1}
const say=['Give me an exercise','I am not sure. Can you give me a hint?','What does normal mean again?']
const r=await Promise.all(['c1','c2','c4'].flatMap(id=>['table','socratic'].map(async d=>[d,await go(d,id,say)])))
for(const d of ['table','socratic']){const a=r.filter(x=>x[0]===d).flatMap(x=>x[1]);const med=i=>a.map(x=>x[i]).sort((p,q)=>p-q)[a.length>>1];console.log(d,'turns',a.length,'visible',med(0),'raw first',med(1),'done',med(2))}
