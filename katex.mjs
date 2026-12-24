import katex from 'katex'; import fs from 'node:fs'
const m=JSON.parse(fs.readFileSync('../out/linalg/formulas.json')); let bad=0,ex=[]
for(const f of m){try{katex.renderToString(f,{throwOnError:true,strict:false})}catch(e){bad++;ex.push(e.message.slice(0,90))}}
console.log('formulas',m.length,'fail to render',bad,ex.slice(0,4))
