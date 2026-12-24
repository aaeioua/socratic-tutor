// Keyword rankings from Convex, top 20 pages each. Queries run in parallel.
import fs from 'node:fs'; import {ConvexHttpClient} from 'convex/browser'; import {anyApi} from 'convex/server'
import {CORPORA,stemQuery,uniq} from './lib.mjs'; import {questions} from './questions.mjs'
const c=new ConvexHttpClient('http://127.0.0.1:3230')
export const find=async(t,ix,q,n=20)=>uniq((await c.query(anyApi.s.find,{t,ix,q,n:n*3})).map(r=>r.page)).slice(0,n)
export const topK=(co,q,n)=>find(co+'_page','stemt',stemQuery(q),n)
if(process.argv[1]===import.meta.filename){
  const long='one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen lagrange'
  try{ console.log('17 words:',(await find('hl_page','raw',long,3))) }catch(e){ console.log('17 words error:',String(e).slice(0,300)) }
  const t0=Date.now(), out={}
  await Promise.all(CORPORA.flatMap(co=>questions.map(async x=>{ const withOn=x.q+' '+x.on; const o=out[`${co}/${x.id}`]={}
    const raw=x.q.split(/\s+/).slice(0,16).join(' ')
    ;[o.raw_page,o.raw_chunk,o.stem_page,o.stem_chunk,o.stemt_page,o.stemt_chunk,o.stemt_page_on]=await Promise.all([find(co+'_page','raw',raw),find(co+'_chunk','raw',raw),find(co+'_page','stem',stemQuery(x.q)),find(co+'_chunk','stem',stemQuery(x.q)),find(co+'_page','stemt',stemQuery(x.q)),find(co+'_chunk','stemt',stemQuery(x.q)),find(co+'_page','stemt',stemQuery(withOn))]) })))
  fs.writeFileSync('runs/kw.json',JSON.stringify(out)); console.log(Object.keys(out).length*7,'searches',Date.now()-t0,'ms')
  for(const x of questions.slice(0,12)) console.log(x.id,x.q.slice(0,50).padEnd(50),'|',stemQuery(x.q),'|',out['j/'+x.id].stemt_page.slice(0,5).join(','))
}
