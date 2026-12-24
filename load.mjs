import {ConvexHttpClient} from 'convex/browser'; import {anyApi} from 'convex/server'
import {CORPORA,pagesOf,pageText,sectionOf,stemText,chunks} from './lib.mjs'
const c=new ConvexHttpClient('http://127.0.0.1:3230')
const send=async(t,rows)=>{ while(await c.mutation(anyApi.s.clear,{t})); for(let i=0;i<rows.length;i+=50) await c.mutation(anyApi.s.add,{t,rows:rows.slice(i,i+50)}); console.log(t,rows.length) }
const row=(co,page,k,text)=>{ const s=stemText(text); return {page,k,raw:text,stem:s,stemt:stemText(sectionOf(co,page).join(' '))+' '+s} }
for(const co of CORPORA){ await send(co+'_page',pagesOf(co).map(p=>row(co,p,String(p),pageText(co,p)))); await send(co+'_chunk',chunks(co).map(x=>row(co,x.page,x.k,x.text))) }
