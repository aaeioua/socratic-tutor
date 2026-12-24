// The same Sonnet searches run against each index: is the stemmed copy, the title prefix or the smaller passage worth it?
import fs from 'node:fs'; import {questions} from './questions.mjs'; import {stemQuery,rrf,outline,bookOf} from './lib.mjs'; import {find} from './kw.mjs'
const J=f=>JSON.parse(fs.readFileSync('runs/'+f)), A=J('ask-claude-sonnet-5-6.json'), R=J('ranks.json'), out={}
await Promise.all(['hl','j'].flatMap(c=>questions.map(async x=>{ const k=`${c}/${x.id}`, qs=A[k].data.queries.slice(0,3), o=out[k]={}
  for(const u of ['page','chunk']) for(const ix of ['raw','stem','stemt']) o[`v_${ix}_${u}`]=rrf(...await Promise.all(qs.map(q=>find(`${c}_${u}`,ix,ix==='raw'?q:stemQuery(q),20)))).slice(0,20)
  Object.assign(R[k],o) })))
fs.writeFileSync('runs/ranks.json',JSON.stringify(R)); const S=J('grade-claude-sonnet-5-6.json'), H=J('grade-claude-haiku-5-5.json'); const g=k=>new Set(Object.keys(S[k]).filter(p=>S[k][p]===2).map(Number))
const sec=(c,p)=>{ const o=outline(bookOf(c)), i=o.findIndex(x=>x.page===p); if(i<0) return []; const e=(o.slice(i+1).find(x=>x.page>p)||{page:p+20}).page; return Array.from({length:Math.max(1,e-p+1)},(_,q)=>p+q) }
let un=0; for(const t of Object.keys(out['j/q01'])){ const h=[1,3,5].map(n=>Object.keys(out).filter(k=>out[k][t].slice(0,n).some(p=>g(k).has(p))).length); const u=Object.keys(out).reduce((s,k)=>s+out[k][t].slice(0,5).filter(p=>H[k][p]===undefined).length,0); console.log(t.padEnd(14),h.map(a=>Math.round(a/.8)+'%').join(' '),'ungraded in top 5:',u) }
const K=Object.keys(out), inSec=k=>sec(k.split('/')[0],R[k].sec.sonnet[0]).some(p=>g(k).has(p)), in3=k=>R[k].sonnet.slice(0,3).some(p=>g(k).has(p)); console.log('first section',K.filter(inSec).length,'top 3',K.filter(in3).length,'either',K.filter(k=>inSec(k)||in3(k)).length,'of',K.length)
