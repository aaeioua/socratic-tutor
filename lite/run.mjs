// PROTOTYPE: LiteParse over the trial pages, plus its own complexity flags
import {LiteParse} from '@llamaindex/liteparse'; import fs from 'fs';
const [book,ocr,backend]=process.argv.slice(2);
const p=new LiteParse({outputFormat:'markdown',ocrEnabled:ocr!=='no',ocrBackend:backend||undefined,extractBlocks:true,quiet:true});
const t=performance.now(); const r=await p.parse(`../${book}.pdf`); const s=(performance.now()-t)/1e3;
const tag=ocr==='no'?'lite-text':'lite-ocr';
fs.mkdirSync(`../out/${tag}`,{recursive:true});
if(book.startsWith('sub-')){ r.pages.forEach((g,i)=>{fs.writeFileSync(`../out/${tag}/${book.slice(4)}-${i+1}.md`,g.markdown); fs.writeFileSync(`../out/${tag}/${book.slice(4)}-${i+1}.json`,JSON.stringify(g.blocks))}); }
console.log(book,tag,r.pages.length,'pages',s.toFixed(2)+'s','rss',Math.round(process.memoryUsage().rss/1e6)+'MB','outline',r.outline.length);
