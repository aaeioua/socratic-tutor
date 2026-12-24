// What each model's final answer missed, and the two-lookup counts.
import fs from 'node:fs'; import {questions} from './questions.mjs'; const J=f=>JSON.parse(fs.readFileSync('runs/'+f)), S=J('grade-claude-sonnet-5-6.json')
for(const m of ['sonnet-5-6','haiku-5-5']){ const F=J(`final-claude-${m}-on.json`); for(const b of ['hl','j']) for(const x of questions){ const k=`${b}/${x.id}`, g=Object.keys(S[k]).filter(p=>S[k][p]===2).map(Number); if(!F[k].pages.some(p=>g.includes(p))) console.log(m,k,x.kind,'|',x.q,'| named',F[k].pages.join(','),'| answers on',g.join(','),'| shown',F[k].shown.flat().map(s=>s.split('.')[0]).join(',')) } }
const off=J('final-claude-haiku-5-5-off.json'); for(const k in off) if(off[k].pages.length) console.log('haiku off-book',k,off[k].pages)
