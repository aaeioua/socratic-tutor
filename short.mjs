// PROTOTYPE. Three ways to carry on a long Thread: full (resume), kept (Learner's words + question list + last 6 exchanges), tail (last 6 exchanges only).
import {concepts,pages} from './engine.mjs'; import {source} from './prompts.mjs'
export const LAST=6
const cap=(s,n)=>s.length>n?s.slice(0,n)+' [cut]':s
export function shorten(t,how){
  const n=structuredClone(t); if(how==='full'){n.session={id:t.session.id,fork:true};return n}
  const users=t.messages.filter(m=>m.role==='user'), cut=Math.max(0,users.length-LAST), at=t.messages.indexOf(users[cut])
  const recent=t.messages.slice(at).map(m=>m.role==='user'?{role:'user',content:`<learner>\n${m.shown||'[opened the Thread]'}\n</learner>`}:m)
  const old=users.slice(0,cut).map(m=>m.shown).filter(Boolean)
  const lg=t.state.log.filter(l=>l.question)
  const head=how==='kept'?`<earlier>\nThis Thread is longer than what you see here. Your own older replies have been left out. If the Learner refers to something in one of them, say you can no longer see it and do not guess what it said.\nEverything the Learner wrote before the messages below, oldest first. Requests about how you write still hold:\n${old.map(x=>`- ${cap(x,600).replace(/\n+/g,' ')}`).join('\n')}\nQuestions you have already asked, and how they went:\n${lg.map(l=>`- ${l.concept}: ${l.question} (${l.result})`).join('\n')}\n</earlier>\n`:''
  // the current Concept's pages go in with the next message, because `seen` is emptied
  n.seen=[]; n.session=null; n.messages=recent; n.raw=undefined
  if(head) n.messages[0]={...n.messages[0],content:head+n.messages[0].content}
  return n }
