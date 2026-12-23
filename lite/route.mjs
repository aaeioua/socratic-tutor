// PROTOTYPE rule: which pages should a vision model read? Uses only LiteParse's own output.
import {LiteParse} from '@llamaindex/liteparse';
const M=/[∀-⋿⟨⟩≅≡∂∑∫√ϕφψθσμπλ∆Δ]|\$[^$]+\$/g;
await Promise.all(['hungerford','lecun','judson'].map(async b=>{
 const o={ocrEnabled:false,quiet:true}; const t=performance.now();
 const r=await new LiteParse({...o,outputFormat:'markdown',extractBlocks:true}).parse(`../${b}.pdf`);
 const c=await new LiteParse(o).isComplex(`../${b}.pdf`); const C=Object.fromEntries((Array.isArray(c)?c:c.pages).map(x=>[x.pageNumber,x]));
 const n={scan:0,maths:0,table:0,figure:0,textOnly:0}; const plain=[];
 for(const p of r.pages){const x=C[p.pageNum]; const m=(p.markdown.match(M)||[]).length;
  if(x.fullPageImage||x.isGarbled||x.textLength<50) n.scan++; else if(m>=3) n.maths++; else if((p.blocks||[]).some(k=>k.kind==='table')) n.table++; else if(x.layout?.figureCount) n.figure++; else {n.textOnly++; plain.push(p.pageNum)}}
 console.log(b,r.pages.length,JSON.stringify(n),((performance.now()-t)/1e3).toFixed(1)+'s','plain pages:',plain.slice(0,25).join(','));
}));
