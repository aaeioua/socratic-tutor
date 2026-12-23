import {LiteParse} from '@llamaindex/liteparse';
for (const b of ['hungerford','lecun','judson']){ const t=performance.now(); const p=new LiteParse({ocrEnabled:false,quiet:true,outputFormat:'json'}); const r=await p.isComplex(`../${b}.pdf`).catch(e=>({e}));
 const a=Array.isArray(r)?r:r.pages; const s=((performance.now()-t)/1e3).toFixed(1); if(!a){console.log(b,r);continue}
 const n=f=>a.filter(f).length; console.log(b,'pages',a.length,s+'s','needsOcr',n(x=>x.needsOcr),'garbled',n(x=>x.isGarbled),'fullPageImage',n(x=>x.fullPageImage),'fullPageImage&&!needsOcr',n(x=>x.fullPageImage&&!x.needsOcr),'not fullPage:',a.filter(x=>!x.fullPageImage).map(x=>x.pageNumber).slice(0,15).join(',')) }
