// The model turns a question into searches and names likely sections, in one request.
import fs from 'node:fs'; import {ask} from './model.mjs'; import {outline,bookOf} from './lib.mjs'; import {questions} from './questions.mjs'
const SKIP=/^(Reading Questions|Exercises|Programming Exercises?|References and Suggested Readings?|Cover|Notations|Contents|Preface|Acknowledgements|To The|Bibliography|Answers|Index|Back Matter|Notation|GNU|Hints)/
export const toc=c=>outline(bookOf(c)).filter(x=>!SKIP.test(x.title)).map(x=>'  '.repeat(x.level-1)+x.title+' (from p. '+x.page+')').join('\n')
export const system=c=>`You find passages in a textbook for a tutor. A Learner asked something, and the tutor needs the page that answers it.

Search matches exact words, ignoring endings such as -s or -ing. It knows no synonyms and has no typo tolerance, so use the words the book itself would print, such as the name of the theorem or the technical term.

Contents of the book:
${toc(c)}

Reply with JSON only: {"queries": [1 to 3 different searches of 2 to 6 words, best first], "sections": [1 to 3 starting page numbers from the contents, best first]}`
export const user=x=>`The Thread is on: ${x.on}\n${x.prev?`The tutor just wrote: ${x.prev}\n`:''}The Learner wrote: ${x.q}`
export const json=t=>{ try{ return JSON.parse(t.match(/\{[\s\S]*\}/)[0]) }catch{ return null } }
export async function pool(items,n,f){ let i=0; await Promise.all(Array.from({length:n},async()=>{ while(i<items.length) await f(items[i++]) })) }
if(process.argv[1]===import.meta.filename){
  const model=process.argv[2], cs=process.argv[3].split(','), file=`runs/ask-${model}.json`, out=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{}
  const todo=cs.flatMap(c=>questions.map(x=>[c,x])).filter(([c,x])=>!out[`${c}/${x.id}`]?.data)
  await pool(todo,+(process.argv[4]||5),async([c,x])=>{ const r=await ask({model,system:system(c),messages:[{role:'user',content:user(x)}]}); out[`${c}/${x.id}`]={data:json(r.text),error:r.error,meta:r.meta}; if(r.error||!json(r.text)) console.log(c,x.id,r.error,r.text.slice(0,200)) })
  fs.writeFileSync(file,JSON.stringify(out,null,1)); const ms=Object.values(out).map(o=>o.meta.ms).sort((a,b)=>a-b)
  console.log(model,Object.keys(out).length,'median ms',ms[ms.length>>1],'cost',Object.values(out).reduce((s,o)=>s+(o.meta.cost||0),0).toFixed(3)); for(const k of ['hl/q09','j/q13','hl/q24','j/q31','hl/q17']) console.log(k,JSON.stringify(out[k]?.data)) }
