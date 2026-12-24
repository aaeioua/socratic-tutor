import fs from 'node:fs'; import {questions} from './questions.mjs'; import {pageText} from './lib.mjs'
const S=JSON.parse(fs.readFileSync('runs/grade-claude-sonnet-5-6.json')); let s=20261224; const rnd=()=>(s=(s*1103515245+12345)%2147483648)/2147483648
const all=g=>Object.entries(S).flatMap(([k,o])=>Object.entries(o).filter(([,v])=>v===g).map(([p])=>[k,+p])); const pick=(l,n)=>Array.from({length:n},()=>l.splice(rnd()*l.length|0,1)[0])
for(const [g,n] of [[2,12],[1,8]]) for(const [k,p] of pick(all(g),n)){ const [b,q]=k.split('/'), x=questions.find(x=>x.id===q); console.log(`\n##### ${k} p${p} [${x.on}] ${x.prev?'('+x.prev+') ':''}${x.q}\n`+pageText(b==='hl'?'hv':'j',p).replace(/\s+/g,' ').slice(0,1700)) }
