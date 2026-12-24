import {show,counts} from './restore.mjs'; import {db,cli,vol} from './lib.mjs'; import {execSync} from 'node:child_process'
const dep=['deploy','--typecheck=disable','--codegen=disable','-y'], imp=['import','--replace-all','-y','../out/data.zip'], n='dm-c'
await show('deploy v2 strict on empty',n,dep,'../v2'); await show('import v1 data under strict v2',n,imp)
console.log('  messages now',await db(n).m('seed:count',{table:'messages',cursor:null}).then(r=>r.n))
await show('deploy v2 with checking off',n,dep,'../v2wide'); await show('import v1 data',n,imp)
await show('strict v2 before migrating',n,dep,'../v2')
const d=db(n); let k=0,t=Date.now(); for(;k<7;k++) await d.m('migrate:step',{cursor:null}); console.log('  7 batches, then kill'); execSync(`podman kill ${n}; podman start ${n}`,{stdio:'ignore'}); for(let i=0;i<60;i++){ try{ if((await fetch(d.url+'/version')).ok) break }catch{} await new Promise(r=>setTimeout(r,300)) }
for(;;k++){ const r=await d.m('migrate:step',{cursor:null}); if(r.done) break } console.log('  migrated in',k+1,'batches',(Date.now()-t)/1e3+'s with the restart')
console.log('  meta',(await d.m('seed:count',{table:'meta',cursor:null})).first); await show('strict v2 after migrating',n,dep,'../v2'); console.log('  messages',(await counts(n)).messages, vol(n))
