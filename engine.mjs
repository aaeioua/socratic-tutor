// PROTOTYPE. One turn of each design. t = {design, model, state, messages (app-owned history), session}
import fs from 'node:fs'; import path from 'node:path'
import * as P from './prompts.mjs'; import {apply,moves,newThread,KINDS,REVEAL,covered,lastPart,advance} from './policy.mjs'; import {ask} from './model.mjs'
const H=import.meta.dirname
export const concepts=Object.fromEntries(['hungerford','judson'].map(b=>[b,JSON.parse(fs.readFileSync(path.join(H,`concepts-${b}.json`)))]))
export const pages=(book,c)=>c.pages.map(n=>{const f=`p${String(n).padStart(3,'0')}.md`;const d=book==='hungerford'?'../parsed/hungerford-ch8':'../concept-map-trial/text/judson';return `<page n="${n}">\n${fs.readFileSync(path.join(H,d,f),'utf8').replace(/!\[\]\(.*?\)/g,'')}\n</page>`}).join('\n')
const after=(book,c)=>concepts[book][concepts[book].findIndex(x=>x.id===c.id)+1]??null
export const thread=({design,model,book,concept,mode})=>({design,model,book,state:{...newThread(concept,mode),next:after(book,concept)},messages:[],session:null,seen:[]})
export const visible=t=>t.replace(/<judge>[\s\S]*?(<\/judge>|$)/,'').replace(/<asked[\s\S]*$/,'').replace(/<a?s?k?e?d?$/,'').trim()
const parseJudge=t=>{const m=t.match(/<judge>([\s\S]*?)<\/judge>/); if(!m) return null; const kind=m[1].match(/"kind"\s*:\s*"(\w+)"/)?.[1]; return {check:m[1].match(/"check"\s*:\s*"([\s\S]*?)"\s*,\s*"kind"/)?.[1]??'',kind:KINDS[kind]?kind:null}}
const parseAsked=t=>{const m=t.match(/<asked\s+part="?(\d+)"?\s*>([\s\S]*?)(<\/asked>|$)/); if(!m) return null; const v=visible(t); const q=v.split(/(?<=[.?!:])\s+|\n+/).filter(x=>x.includes('?')).at(-1)??v.slice(-200); return {part:+m[1]-1,expects:m[2].trim(),question:q}}
const SYS={socratic:P.SOCRATIC,prose:P.PROSE,table:P.TABLE,two:P.WRITER}
export async function turn(t,text,{button=false,open=false,onText=()=>{},effort='low'}={}){
  const code=t.design==='table'||t.design==='two', calls=[]; let judge=null
  const c=t.state.concept, need=[c,...(lastPart(t.state)?[t.state.next]:[])].filter(x=>!t.seen.includes(x.id)), pre=need.map(x=>P.source(x,pages(t.book,x))+'\n\n').join(''); t.seen.push(...need.map(x=>x.id))
  if(t.design==='two'&&!button&&!open){
    const r=await ask({model:t.model,system:P.JUDGE_ONLY,effort,schema:P.JUDGE_SCHEMA,messages:[{role:'user',content:`${P.source(c,pages(t.book,c))}\n\n${P.state(t.state)}\n<recent>\n${t.messages.slice(-4).map(m=>`${m.role==='user'?'Learner':'Tutor'}: ${m.shown??visible(m.content)}`).join('\n')}\n</recent>\n<learner>\n${text}\n</learner>`}]})
    calls.push(r.meta); judge=r.data; if(!judge) return {error:r.error||'no judgement',calls} }
  const body=button?(code?P.buttonTurn(t.state,t.design==='two'):`[The Learner pressed "just tell me".]`):open?(code?P.openTurn(t.state,t.design==='two'):`[The Learner opened a Thread on "${c.name}". ${t.state.mode==='tutor'?'You lead: ask one opening question.':''}]`)
    :t.design==='table'?P.tableTurn(t.state,text):t.design==='two'?P.writerTurn(t.state,text,judge.kind,judge.check):text
  t.messages.push({role:'user',content:pre+(t.raw??P.instr(t.instructions))+body,shown:button?'[just tell me]':open?'':text})
  const r=await ask({model:t.model,system:SYS[t.design],messages:t.messages,session:t.session,effort,onText:x=>onText(visible(x))}); calls.push(r.meta)
  if(r.error){t.messages.pop();t.seen.splice(t.seen.length-need.length);return {error:r.error,calls}}
  t.messages.push({role:'assistant',content:r.text})
  const before=t.state; let move=null
  if(code){ judge??=parseJudge(r.text)
    if(!judge?.kind&&!button&&!open){ const j=await ask({model:t.model,system:P.JUDGE_ONLY+' Answer with one JSON object: {"check": "...", "kind": "..."}.',effort,messages:[{role:'user',content:`${P.state(before)}\n<learner>\n${text}\n</learner>`}]}); calls.push(j.meta); judge=parseJudge('<judge>'+j.text+'</judge>'); if(judge) judge.fallback=true } const kind=button?'wants_answer':open?'other':judge?.kind
    if(kind){ move=button?REVEAL(before.open):open?'open the Thread':moves(before)[kind]; t.state=apply(before,kind,parseAsked(r.text))
      if(covered(t.state)&&t.state.mode==='tutor'&&t.state.next){ const o=t.state.open; t.state={...advance(t.state,after(t.book,t.state.next)),open:o&&{...o,part:0}} } } }
  return {reply:visible(r.text),raw:r.text,judge,move,calls,state:t.state}
}
