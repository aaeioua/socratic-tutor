// PROTOTYPE: how many formulas does KaTeX reject, per parser and book?
const katex=require('./vendor/x-katex-0.16.22/package/dist/katex.js'),fs=require('fs');
for(const t of fs.readdirSync('pages-md')){const r={};const bad=[];
 for(const f of fs.readdirSync('pages-md/'+t)){const b=f.split('-')[0];r[b]??=[0,0];const s=fs.readFileSync(`pages-md/${t}/${f}`,'utf8');
  for(const m of s.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g)){r[b][1]++;try{katex.renderToString((m[1]??m[2]).trim(),{throwOnError:true,strict:false})}catch(e){r[b][0]++;bad.push(f+': '+(m[1]??m[2]).trim().slice(0,70).replace(/\n/g,' '))}}}
 console.log(t.padEnd(14),Object.entries(r).map(([b,[x,n]])=>`${b} ${x}/${n} rejected`).join('  '));bad.slice(0,4).forEach(x=>console.log('     ',x))}
