import {cli,db,vol,mem} from './lib.mjs'; export const tables='meta settings projects threads messages log concepts links sources chapters pages positions passages requests jobs'.split(' ')
export const counts=async n=>{ const d=db(n),o={}; await Promise.all(tables.map(async table=>{ let c=null,k=0; do{ const r=await d.m('seed:count',{table,cursor:c}); k+=r.n; c=r.next }while(c); o[table]=k })); return o }
export const show=async(l,n,args,cwd)=>{ const r=cli(n,args,cwd); console.log(`[${n}] ${l}: ${r.ok?'ok':'FAILED'} ${r.s}s`,r.ok?'':'\n'+r.out.slice(-900)); return r }
