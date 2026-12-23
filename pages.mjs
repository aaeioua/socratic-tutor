// PROTOTYPE: whole-book LiteParse text, one file per PDF page, plus the outline
import {LiteParse} from '@llamaindex/liteparse'; import fs from 'fs';
const [book,out]=process.argv.slice(2);
const p=new LiteParse({outputFormat:'markdown',ocrEnabled:false,quiet:true});
const t=performance.now(); const r=await p.parse(`../${book}.pdf`);
fs.mkdirSync(`${out}/${book}`,{recursive:true});
r.pages.forEach((g,i)=>fs.writeFileSync(`${out}/${book}/p${String(i+1).padStart(3,'0')}.md`,g.markdown));
fs.writeFileSync(`${out}/${book}-outline.json`,JSON.stringify(r.outline,null,1));
console.log(book,r.pages.length,((performance.now()-t)/1e3).toFixed(1)+'s',r.pages.reduce((a,g)=>a+g.markdown.length,0),'chars',r.outline.length,'outline entries');
