// PROTOTYPE. Runs on every start: read the admin key, set Convex's variables, load the functions, then serve.
import fs from 'node:fs'; import crypto from 'node:crypto'; import {spawn, spawnSync} from 'node:child_process'
import {exportJWK, generateKeyPair, exportPKCS8} from 'jose'
const t0=Date.now(), log=(...a)=>console.log(`[start +${((Date.now()-t0)/1e3).toFixed(1)}s]`,...a)
const CONVEX='http://convex:3210'
// Secrets the app owns, made once and kept in its own volume.
if(!fs.existsSync('/state/secrets.json')){
  const {publicKey,privateKey}=await generateKeyPair('ES256',{extractable:true})
  const kid=crypto.randomUUID()
  fs.writeFileSync('/state/secrets.json',JSON.stringify({kid,pem:await exportPKCS8(privateKey),jwks:{keys:[{...await exportJWK(publicKey),kid,alg:'ES256',use:'sig'}]},bridge:crypto.randomBytes(32).toString('hex')}),{mode:0o600})
  log('made secrets')
}
const s=JSON.parse(fs.readFileSync('/state/secrets.json','utf8'))
for(;;){ try{ if((await fetch(CONVEX+'/version')).ok&&fs.existsSync('/keys/admin_key')) break }catch{} await new Promise(r=>setTimeout(r,300)) }
log('convex is up')
const env={...process.env,CONVEX_SELF_HOSTED_URL:CONVEX,CONVEX_SELF_HOSTED_ADMIN_KEY:fs.readFileSync('/keys/admin_key','utf8').trim(),CI:'1'}
const cli=(...a)=>{ const r=spawnSync('node_modules/.bin/convex',a,{env,encoding:'utf8'}); if(r.status){ console.error(r.stdout,r.stderr); throw new Error('convex '+a[0]+' failed') } return r.stdout+r.stderr }
fs.writeFileSync('/tmp/env',[`JWKS=data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify(s.jwks)).toString('base64')}`,`BRIDGE_SECRET=${s.bridge}`,`APP_URL=http://app:3001`].join('\n'),{mode:0o600})
cli('env','set','--force','--from-file','/tmp/env'); fs.rmSync('/tmp/env'); log('variables set')
try{ log('functions loaded',cli('deploy','--typecheck=disable','--codegen=disable','-y').trim().split('\n').at(-1)) }
catch(e){ log('DEPLOY FAILED, not serving:',e.message); process.exit(1) }
const kids=[['node',['bridge.mjs']],['node_modules/.bin/next',['start','-p','3000']]].map(([c,a])=>spawn(c,a,{stdio:'inherit',env:{...process.env,BRIDGE_SECRET:s.bridge}}))
for(const k of kids) k.on('exit',c=>{ log('child exited',c); process.exit(1) })
for(const g of ['SIGTERM','SIGINT']) process.on(g,()=>{ kids.forEach(k=>k.kill(g)); setTimeout(()=>process.exit(0),500) })
