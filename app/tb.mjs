import {show,counts,tables} from './restore.mjs'; import {db,vol} from './lib.mjs'; import fs from 'node:fs'; import {execSync} from 'node:child_process'
const a=await counts('dm-a'), check=async()=>{ const b=await counts('dm-b'); console.log('  same counts',tables.every(t=>a[t]===b[t])); const [fa,fb]=[await db('dm-a').m('seed:files'),await db('dm-b').m('seed:files')]; console.log('  same files',JSON.stringify(fa)===JSON.stringify(fb),'search',await db('dm-b').m('seed:search',{q:'normal subgroup'}),vol('dm-b')) }
console.log(a); const imp=f=>['import','--replace-all','-y',f]
await show('restore full backup',  'dm-b',imp('../out/full.zip')); await check()
await show('restore it again','dm-b',imp('../out/full.zip')); await check()
// data-only zip plus the files kept once in a folder
execSync('rm -rf ../out/store ../out/built && mkdir -p ../out/store ../out/built && cd ../out/store && unzip -q ../full.zip "_storage/*" && cd ../built && unzip -q ../data.zip && cp -r ../store/_storage . && rm -f ../built.zip && zip -q -r ../built.zip .')
await show('restore data zip with files put back','dm-b',imp('../out/built.zip')); await check()
await show('restore data zip without files','dm-b',imp('../out/data.zip')); await check()
