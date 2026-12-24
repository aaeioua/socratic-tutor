// PROTOTYPE, but this module is the part worth keeping: the tutoring policy as pure functions. No I/O, no model.
// The model judges the Learner's message as one of KINDS. Code decides what happens for each kind, from the state of the open question.
export const MAX_TRIES=3
export const KINDS={
 right:'the answer is correct and the reasoning they gave supports it (or the question needed no reasoning)',
 right_no_reason:'the answer is correct but they gave no reason, or could have guessed it',
 right_bad_reason:'the conclusion is correct but the reasoning given for it is wrong',
 partial:'part of a correct answer, with something essential missing and nothing wrong',
 wrong:'the answer contains a mistake that matters',
 dont_know:'they say they do not know, are lost, or have not met this',
 asks_fact:'they ask for a definition, notation, fact, example or where something is',
 asks_why:'they ask how or why something works, which they could try to work out',
 wants_answer:'they ask to be told the answer, or to stop being asked',
 pushback:'they dispute something the tutor said',
 other:'anything else: small talk, steering, choosing what to do next'}
export const newThread=(concept,mode='learner')=>({mode,concept,open:null,parts:concept.parts.map(()=>({status:'untouched'})),log:[],next:null})
// Untouched parts first, then parts that were shown or needed help.
const pick=ps=>{const i=ps.findIndex(p=>p.status==='untouched'); return i>=0?i:ps.findIndex(p=>p.status!=='passed')}
const untested=s=>pick(s.parts)
export const covered=s=>s.parts.every(p=>p.status==='passed')
// Is the open question the last thing left in this Concept? Then the next Concept's pages are needed this turn.
export const lastPart=s=>s.mode==='tutor'&&!!s.next&&!!s.open&&s.parts.every((p,i)=>p.status==='passed'||i===s.open.part)
export const advance=(s,next)=>({...newThread(s.next,s.mode),log:s.log,next})
// What to do after a success, or when nothing is open.
function onward(s,after){
  const parts=s.parts.map((p,i)=>i===after?{status:'passed'}:p), i=pick(parts)
  if(s.mode==='tutor') return i>=0?`Then ask one question on part ${i+1}.`:`Then say this Concept is covered${s.next?` and ask one opening question on the next one, "${s.next.name}", part 1`:''}.`
  return i>=0?`Then stop asking. Offer in one sentence what they could do next: part ${i+1} of this Concept, or whatever they want. Do not ask a maths question.`:`Then say in one sentence that they have covered every part of this Concept, and leave the next step to them. Do not ask a maths question.`
}
const HINT=[
 'Say plainly what is right and what is not. Do not give the answer. Ask one small question aimed at the exact point where it goes wrong, or say where to look.',
 'Say plainly what is right and what is not. Name the principle or do the next step for them, on this problem or a smaller example. Then ask one small question that finishes it.']
const EXPLAIN='Stop questioning. Explain the full answer clearly and briefly, starting from what they already have right. Then ask one short question on the same part that is different from the one they missed.'
const TEACH='This is new to them, so do not ask them to guess. Teach this part first: a short explanation and one small worked example that is different from the open question. Then ask the open question again, so they can now try it. Only if your explanation has already given its answer away, ask one easy question on a similar example instead.'
// The table for this turn: one instruction per kind.
export function moves(s){
  const o=s.open, tries=o?.tries??0, fresh=!s.parts.some(p=>p.status==='passed'||p.status==='shown')&&tries===0
  const miss=tries+1>=MAX_TRIES?EXPLAIN:HINT[tries]
  const win=o&&(o.helped)?`Confirm in one sentence.${o.root&&o.root!==o.question?` If that was only a step, finish the original question yourself in a sentence or two ("${o.root}").`:''} They had help with this, so then ask one fresh question on part ${o.part+1}, as demanding as the original but different from it, to check it holds without help.`:`Confirm in one sentence, naming what made it right. ${onward(s,o?.part)}`
  const m={
   right:win,
   right_no_reason:o?.askedWhy?`Confirm, and give the reason yourself in a sentence or two. ${onward(s,o?.part)}`:'Say it is right, then ask for the reason. Nothing else.',
   right_bad_reason:tries+1>=MAX_TRIES?EXPLAIN:'Say the conclusion is right but the reason does not hold. Ask one question that exposes the flaw, such as a case where their reason fails.',
   partial:miss.replace('Say plainly what is right and what is not.','Say what is right and that something is missing.'),
   wrong:miss,
   dont_know:fresh?TEACH:miss,
   asks_fact:`Answer directly and briefly, and cite the page. ${o?'Then return to the open question in one sentence.':'Do not add a question.'}`,
   asks_why:o?'Answer it if it is a side question. If it is the open question turned round, treat it as "dont_know".':fresh||s.askedBack?'Explain it clearly and briefly. Then ask one short question that checks the key step.':'Ask for their first idea, and give them something concrete to start from. Say they can ask to be told.',
   wants_answer:reveal(o),
   pushback:'Check the point again against the pages. If you were right, say so and show it with a concrete case, without softening it. If you were wrong, say so and correct it. Ask a question only if one is still open.',
   other:s.mode==='tutor'?`Reply briefly. ${o?'Then return to the open question.':`Then ask one question on part ${Math.max(0,untested(s))+1}.`}`:'Do what they ask. Keep it brief.'}
  return m
}
const reveal=o=>`Give the full answer now, with the reasoning, clearly and briefly. No remark about them asking, no conditions, no question. ${o?'End by saying they can put the key idea in their own words if they want, and that a different question on this will come up later.':''}`
export const REVEAL=reveal
// Apply the judgement. Returns the new state. `asked` is the question the reply ended on, if any.
export function apply(s,kind,asked,{button=false}={}){
  s=structuredClone(s); const o=s.open; const i=o?.part; let taught=false
  const note=(result)=>{s.log.push({concept:s.concept.name,part:i==null?null:s.concept.parts[i],kind,result,tries:o?.tries??0,helped:!!o?.helped,justTaught:!!o?.taught,question:o?.question??null})}
  const m=moves(s)[kind]??''
  if(kind==='wants_answer'){ if(o){s.parts[i]={status:'shown'};note('revealed')} s.open=null }
  else if(kind==='right'||(kind==='right_no_reason'&&o?.askedWhy)){ if(o){ if(kind==='right'&&!o.helped){s.parts[i]={status:'passed'};note('passed alone')} else {s.parts[i]={status:'shaky'};note(kind==='right'?'passed with help':'right, no reason given')} } s.open=null }
  else if(kind==='right_no_reason'&&o){ o.askedWhy=true; note('right, reason asked for') }
  else if(['wrong','partial','right_bad_reason','dont_know'].includes(kind)&&o){
    note(kind==='dont_know'?'did not know':'missed'); o.tries++; o.helped=true
    if(m===EXPLAIN||m===TEACH){ s.parts[i]={status:'shown'}; s.open=null; taught=true } }
  else if(kind==='asks_why'&&!o) s.askedBack=!s.askedBack
  if(asked){
    const part=Number.isInteger(asked.part)&&s.parts[asked.part]?asked.part:(i??Math.max(0,untested(s)))
    if(s.open&&s.open.part===part){ s.open.question=asked.question; s.open.expects=asked.expects }
    else s.open={part,root:asked.question,question:asked.question,expects:asked.expects,tries:0,helped:false,askedWhy:false,taught} }
  return s
}
