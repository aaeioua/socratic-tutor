import {inst,vol} from './lib.mjs'; const i=inst('dm-a'),H={Authorization:'Convex '+i.key,'Content-Type':'application/json','Convex-Client':'npm-cli-1.52.0'}
const q=async(path,args={})=>(await fetch(i.url+'/api/query',{method:'POST',headers:H,body:JSON.stringify({path,args,format:'json'})})).json()
console.log('before',vol('dm-a')); let l=await q('_system/cli/exports:getLatest'); console.log(JSON.stringify(l).slice(0,600))
for(let k=0;k<4&&l.value;k++){ const x=await fetch(`${i.url}/api/export/delete/${l.value._id}`,{method:'POST',headers:H,body:'{}'}); console.log(l.value._id,x.status,(await x.text()).slice(0,200)); if(!x.ok) break; const n=await q('_system/cli/exports:getLatest'); if(n.value?._id===l.value._id) { console.log('still latest',n.value.state); break } l=n }
await new Promise(r=>setTimeout(r,3000)); console.log('after',vol('dm-a'))
