import {open,login,state,sleep} from './lib.mjs'
const {b,p,base}=await open(); await state(p,'Signed out'); await p.type('input[name=p]','nope'); await p.click('button'); await sleep(500); console.log('wrong password:',await p.$eval('form b',e=>e.textContent)); await p.reload(); const t=Date.now(); await login(p); console.log('signed in through Convex in',Date.now()-t,'ms')
const q=(tok,path='thread:list')=>fetch(base+'/convex/api/query',{method:'POST',headers:{'Content-Type':'application/json',...(tok?{Authorization:'Bearer '+tok}:{})},body:JSON.stringify({path,args:{},format:'json'})}).then(async r=>r.status+' '+(await r.text()).slice(0,160))
const tok=await p.evaluate(()=>fetch('/auth/token').then(r=>r.text())); console.log('no token:',await q()); console.log('good token:',await q(tok)); const [h,c,s]=tok.split('.'); console.log('tampered:',await q([h,Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(c,'base64url')),sub:'other'})).toString('base64url'),s].join('.')))
console.log('session cookie readable by page script:',await p.evaluate(()=>document.cookie.includes('session'))); console.log('token fetches so far',await p.evaluate(()=>window.tokens)); await sleep(60000*(+process.env.WAIT||0)); 
if(process.env.WAIT) console.log('after',process.env.WAIT,'min: token fetches',await p.evaluate(()=>window.tokens),'|',await p.$eval('#state',e=>e.textContent))
await b.close()
