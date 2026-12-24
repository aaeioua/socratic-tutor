import {cli,db,vol,inst} from './lib.mjs'; import {show,counts,tables} from './restore.mjs'; import fs from 'node:fs'; import {execSync} from 'node:child_process'
await show('redeploy a','dm-a',['deploy','--typecheck=disable','--codegen=disable','-y']); const list=await db('dm-a').m('seed:storageList'); console.log(list)
fs.writeFileSync('../out/storage.jsonl',list.map(({_id,_creationTime,sha256,size,contentType})=>JSON.stringify({_id,_creationTime,sha256,size,contentType})).join('\n')+'\n'); execSync('python3 -I ../build2.py')
await show('deploy to empty d','dm-d',['deploy','--typecheck=disable','--codegen=disable','-y']); await show('restore zip the app built, fresh install','dm-d',['import','--replace-all','-y','../out/built2.zip'])
const [a,b]=[await counts('dm-a'),await counts('dm-d')]; console.log('same counts',tables.every(t=>a[t]===b[t]),'same files',JSON.stringify(await db('dm-a').m('seed:files'))===JSON.stringify(await db('dm-d').m('seed:files')))
