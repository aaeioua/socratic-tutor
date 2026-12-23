import {LiteParse} from '@llamaindex/liteparse'; import fs from 'fs';
const t=performance.now(); const c=await new LiteParse({ocrEnabled:false,quiet:true}).isComplex('../tmp/imgonly.pdf'); const a=Array.isArray(c)?c:c.pages;
console.log('needsOcr',a.filter(x=>x.needsOcr).length,'fullPageImage',a.filter(x=>x.fullPageImage).length,'of',a.length);
const r=await new LiteParse({outputFormat:'json',ocrBackend:'tesseract',quiet:true,numWorkers:4}).parse('../tmp/imgonly.pdf');
fs.writeFileSync('../tmp/ocr_ref.json',JSON.stringify(r.pages.map(p=>({w:p.width,h:p.height,items:p.textItems.map(i=>[i.text,i.x,i.y,i.width,i.height])}))));
console.log(r.pages.length,'pages',((performance.now()-t)/1e3).toFixed(1)+'s');
