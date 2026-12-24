// PROTOTYPE: node runthread.mjs <every|once>. One 9-message Thread, three copies. Instructions change before message 6 and are cleared before message 9.
import fs from 'node:fs'; import {concepts,thread,turn} from './engine.mjs'
const arm=process.argv[2], A='Write maths in plain text, never LaTeX. Keep every reply under 40 words.', B='Reply in Dutch.'
const SAY=['What is a coset?','What does [G:H] mean?','What does normal mean for a subgroup?','Give me an example of a normal subgroup.','What does Theorem 10.3 say?','Give me an example of a subgroup that is not normal.','What is a factor group?','How do you multiply two cosets?','What is the order of G/N?']
const block=(t,first)=>`<instructions>\n${first?'':'The Learner changed their Instructions. These replace all earlier ones.\n'}${t||'None. Go back to how you would normally write.'}\n</instructions>\n`
const out=await Promise.all([0,1,2].map(async r=>{
  const t=thread({design:'table',model:'claude-sonnet-5-6',book:'judson',concept:concepts.judson.find(x=>x.id==='10.c1'),mode:'learner'}); t.session={}; const rows=[]
  for(let i=0;i<SAY.length;i++){ const ins=i<5?A:i<8?B:'', change=i===0||i===5||i===8
    t.raw=arm==='every'||change?block(ins,i<5):''
    const x=await turn(t,SAY[i]), s=x.reply||''; rows.push({r,i:i+1,ins,words:s.split(/\s+/).length,latex:/\$/.test(s),dutch:/\b(het|een|van|voor)\b/.test(s),kind:x.judge?.kind,judgeLine:/<judge>/.test(x.raw||''),err:x.error,reply:s}) }
  return rows}))
fs.writeFileSync(`runs/thread-${arm}.json`,JSON.stringify(out,null,1))
for(const rows of out) console.log(arm,rows.map(x=>x.err?`${x.i}:ERR`:`${x.i}:${x.words}w${x.latex?' tex':''}${x.dutch?' NL':''}${x.judgeLine?'':' NOJUDGE'}`).join(' | '))
