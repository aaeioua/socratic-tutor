import {db} from './lib.mjs'; const d=db(process.argv[2]||'dm-a'); const T=async(l,f)=>{ const t=Date.now(); try{ const r=await f(); console.log(l,Date.now()-t+'ms',JSON.stringify(r).slice(0,200)) }catch(e){ console.log(l,Date.now()-t+'ms FAILED',e.message.slice(0,300)) } }
const c=(await d.m('seed:count',{table:'concepts',cursor:null})).first, p=(await d.m('seed:count',{table:'projects',cursor:null})).first
for(let i=0;i<3;i++) await T('one concept',()=>d.m('replay:concept',{id:c._id})); for(let i=0;i<2;i++) await T('whole project',()=>d.m('replay:project',{id:p._id})); for(const r of [1,50]) await T('fit '+r+' rounds',()=>d.m('replay:fit',{owner:'learner',rounds:r}))
await T('files',()=>d.m('seed:files')); await T('search',()=>d.m('seed:search',{q:'normal subgroup'}))
