import {show,counts,tables} from './restore.mjs'; import {db,vol} from './lib.mjs'; import fs from 'node:fs'; import {execSync} from 'node:child_process'
const a=await counts('dm-a'), check=async()=>{ const b=await counts('dm-b'); console.log('  same counts',tables.every(t=>a[t]===b[t])); const [fa,fb]=[await db('dm-a').m('seed:files'),await db('dm-b').m('seed:files')]; console.log('  same files',JSON.stringify(fa)===JSON.stringify(fb),'search',await db('dm-b').m('seed:search',{q:'normal subgroup'}),vol('dm-b')) }
console.log(a); const imp=f=>['import','--replace-all','-y',f]
execSync('python3 -I ../build.py')
await show('restore data zip with files put back','dm-b',imp('../out/built.zip')); await check()
await show('restore data zip without files','dm-b',imp('../out/data.zip')); await check()
