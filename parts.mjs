// PROTOTYPE: split each Concept into the 2-4 parts a tutor could ask about separately. One request per map.
import fs from 'node:fs'; import {ask} from './model.mjs'
const C='../concept-map-trial/runs/'
const sets={hungerford:[['R-sonnet-a','']],judson:[['R-j06-sonnet','6'],['R-j10-sonnet','10'],['R-j11-sonnet','11']]}
await Promise.all(Object.entries(sets).map(async([book,maps])=>{
  const cs=maps.flatMap(([f,ch])=>JSON.parse(fs.readFileSync(C+f+'.json')).concepts.map(c=>({id:(ch&&ch+'.')+c.id,name:c.name,shows:c.shows,question:c.question,pages:c.pages})))
  const r=await ask({model:'claude-sonnet-5-6',system:'You prepare Concepts from a textbook for a one-to-one tutor.',messages:[{role:'user',content:`Split each Concept into the 2 to 4 parts a learner could get right or wrong separately. A part is a short phrase of at most 12 words, such as "why any two cosets have the same size". Together the parts must cover the "shows" sentence and nothing beyond it. Put them in teaching order. Plain Unicode maths.\n\n${cs.map(c=>`${c.id}: ${c.name}. ${c.shows}`).join('\n')}`}],
    schema:{type:'object',additionalProperties:false,required:['concepts'],properties:{concepts:{type:'array',items:{type:'object',additionalProperties:false,required:['id','parts'],properties:{id:{type:'string'},parts:{type:'array',items:{type:'string'}}}}}}}})
  if(!r.data) return console.log(book,'FAILED',r.error,r.text.slice(0,300))
  for(const c of cs) c.parts=r.data.concepts.find(x=>x.id===c.id)?.parts
  fs.writeFileSync(`concepts-${book}.json`,JSON.stringify(cs,null,1)); console.log(book,JSON.stringify(r.meta)); for(const c of cs) console.log(' ',c.id,c.name,'|',c.parts?.join(' / '))
}))
