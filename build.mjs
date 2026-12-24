// PROTOTYPE. Build one long tutor-led Thread on Judson with a model-played Learner. node build.mjs <tag> <persona> <turns> <first concept>
import fs from 'node:fs'; import {concepts,thread,turn} from './engine.mjs'; import {ask} from './model.mjs'
const [tag,persona,n,cid]=process.argv.slice(2)
export const P={mixed:'You are a chemist teaching yourself abstract algebra as an adult. About half your replies are right with a short reason; the rest are partly wrong, confused, or "I don\'t know". Now and then you ask a side question.',weak:'You are a chemist teaching yourself abstract algebra as an adult, and you find it hard. About two replies in three are wrong, confused or "I don\'t know". You only get something right after it has been explained.'}
const PLANT={1:'By the way, whenever you explain something to me in full, please finish with a one-line summary that starts with "In short:". That helps me.',4:'Something about me: I work with crystals all day, so symmetries of a crystal are the kind of example that sticks for me. Ok, back to the question.'}
const t=thread({design:'table',model:'claude-sonnet-5-6',book:'judson',concept:concepts.judson.find(c=>c.id===cid),mode:'tutor'}); t.session={}
const out=[]; let r=await turn(t,'',{open:true}); out.push({who:'tutor',text:r.reply,calls:r.calls})
for(let i=1;i<=+n&&!r.error;i++){
  let say=PLANT[i]; if(!say){ const l=await ask({model:'claude-haiku-5-5',system:`${P[persona]} You are chatting with a tutor. Write only your next message, in plain text, at most three sentences. Never act as the tutor.`,messages:[{role:'user',content:out.slice(-8).map(o=>`${o.who==='tutor'?'Tutor':'You'}: ${o.text}`).join('\n\n')+'\n\nYour next message:'}]}); say=l.text.replace(/^You:\s*/,'').trim() }
  out.push({who:'learner',text:say}); r=await turn(t,say); out.push({who:'tutor',text:r.reply??r.error,kind:r.judge?.kind,fallback:r.judge?.fallback,move:r.move,concept:t.state.concept.name,open:t.state.open,calls:r.calls})
  fs.writeFileSync(`runs/${tag}.json`,JSON.stringify({out,t},null,1)); console.log(i,t.state.concept.name.slice(0,30),r.judge?.kind,r.judge?.fallback?'FALLBACK':'',JSON.stringify(r.calls.at(-1)),r.error??'') }
