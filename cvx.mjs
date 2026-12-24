// OCR inside a Convex action, and range requests on a stored file.
import fs from 'node:fs'; const U='http://127.0.0.1:3299'
const call=async(k,path,args)=>{const r=await fetch(`${U}/api/${k}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path,args,format:'json'})});const j=await r.json();if(j.status!=='success')throw new Error(JSON.stringify(j).slice(0,300));return j.value}
for(let i=0;;i++){try{await call('mutation','sources:devUrl',{});break}catch(e){if(i>40)throw e;await new Promise(r=>setTimeout(r,500))}}
const up=async f=>{const url=(await call('mutation','sources:devUrl',{})).replace(/^https?:\/\/[^/]+/,U);const t=performance.now();const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/pdf'},body:fs.readFileSync(f)});const id=(await r.json()).storageId;return [id,performance.now()-t|0]}
const [s1]=await up('../scan/ch8.pdf'); const id=await call('mutation','sources:devAdd',{file:s1}); const t=performance.now()
const [s2,ms]=await up('../../parser-trial/hungerford.pdf'); const id2=await call('mutation','sources:devAdd',{file:s2}).catch(e=>e.message)
const u=(await call('query','sources:devGet',{id:id2})).url.replace(/^https?:\/\/[^/]+/,U)
const h=await fetch(u,{headers:{Range:'bytes=60000000-60065535'}}); const b=await h.arrayBuffer(); console.log('67MB upload',ms+'ms','| range request',h.status,b.byteLength,'bytes',h.headers.get('content-range'),h.headers.get('accept-ranges'))
for(;;){const s=await call('query','sources:devGet',{id}); if(s.status!=='waiting'){console.log(((performance.now()-t)/1e3).toFixed(0)+'s',s.status,s.note);break} if(performance.now()-t>1e5){console.log('still waiting');break} await new Promise(r=>setTimeout(r,1000))}
