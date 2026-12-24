import fs from 'node:fs'; const [ids,...tags]=process.argv.slice(2)
const all=tags.flatMap(t=>JSON.parse(fs.readFileSync(`runs/${t}.json`)).map(o=>({...o,tag:t})))
for(const id of [...new Set(all.map(o=>o.case))].filter(i=>ids==='all'||ids.split(',').includes(i))){ const r=all.filter(o=>o.case===id); console.log(`\n######## ${id} | "${r[0].say.slice(0,120)}" | want: ${r[0].want}`)
 for(const o of r) console.log(`\n--- ${o.tag}/${o.design} [${o.kind??'-'}] ${o.words}w ${o.questions}?  ${o.calls.map(c=>c.ms).join('+')}ms\n${o.error??o.reply}`) }
