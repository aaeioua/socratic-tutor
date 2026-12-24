import {Defuddle} from 'defuddle/node'; import {parseHTML} from 'linkedom'; import fs from 'node:fs'
const [d,url]=process.argv.slice(2); const h=fs.readFileSync(`../web/${d}/p.html`,'utf8'); const t=performance.now()
const {document}=parseHTML(h); const r=await Defuddle(document,url,{markdown:true}); fs.mkdirSync('../out/web',{recursive:true}); fs.writeFileSync(`../out/web/${d}.md`,r.content)
console.log(d,(performance.now()-t|0)+'ms',r.title,'| words',r.wordCount,'| headings',(r.content.match(/^#+ /gm)||[]).length,'| maths',(r.content.match(/\$[^$]+\$/g)||[]).length,'| <math left',(r.content.match(/<math/g)||[]).length)
