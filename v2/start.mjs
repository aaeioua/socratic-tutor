// PROTOTYPE. Port 3000 answers from the first second: a status page until the app is ready, or if it can't open.
import fs from 'node:fs'; import http from 'node:http'; import crypto from 'node:crypto'; import {spawn, spawnSync} from 'node:child_process'
import {exportJWK, generateKeyPair, exportPKCS8} from 'jose'
const t0=Date.now(), log=(...a)=>console.log(`[start +${((Date.now()-t0)/1e3).toFixed(1)}s]`,...a)
const CONVEX='http://convex:3210', V=+process.env.APP_VERSION, tool=fs.existsSync('/run/.containerenv')?'podman':'docker'
const {PASSWORD='',LISTEN='127.0.0.1'}=process.env, local=['127.0.0.1','localhost','::1'].includes(LISTEN)
let st={state:'starting'}, act=null
const same=(a,b)=>{const h=x=>crypto.createHash('sha256').update(x).digest(); return crypto.timingSafeEqual(h(a),h(b))}
const esc=s=>String(s).replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`)
const page=(b,refresh)=>`<!doctype html><meta name=viewport content="width=device-width"><title>Socratic Tutor</title>${refresh?'<meta http-equiv=refresh content=2>':''}<body style="font:16px/1.5 system-ui;max-width:640px;margin:40px auto;padding:16px">${b}`
const srv=http.createServer(async(q,r)=>{
  let b=''; for await(const c of q) b+=c
  const p=new URLSearchParams(b), ok=!PASSWORD||(p.has('p')&&same(p.get('p'),PASSWORD))
  const send=(c,h)=>r.writeHead(c,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(h)
  if(q.url==='/health') return r.writeHead(503).end(st.state)
  if(st.state==='starting') return send(503,page('<h1>Starting</h1><p>This usually takes a few seconds. The first start, and an update, can take a minute.</p>',1))
  if(st.state==='nopassword') return send(503,page('<h1>Set a password first</h1><p>The app is open to your network but has no password. Put <code>PASSWORD=…</code> in the <code>.env</code> file beside <code>compose.yaml</code>, then start it again.</p>'))
  if(q.method==='POST'&&ok&&p.has('restore')&&act){ const f=act; act=null; f(); return send(200,page('<h1>Restoring</h1>',1)) }
  const pw=PASSWORD&&!ok?'<input name=p type=password placeholder=Password> ':PASSWORD?`<input type=hidden name=p value="${esc(p.get('p'))}">`:''
  send(503,page(`<h1>${esc(st.title)}</h1><p>${esc(st.text)}</p><form method=post>${pw}${ok?(act?'<button name=restore value=1>Restore that backup</button>':''):'<button>Show details</button>'}</form>${ok&&st.detail?`<pre style="white-space:pre-wrap">${esc(st.detail)}</pre>`:''}`))
}).listen(3000)
if(!local&&!PASSWORD){ st={state:'nopassword'}; log('listening on',LISTEN,'without a password: not opening'); await new Promise(()=>{}) }
if(!fs.existsSync('/state/secrets.json')){
  const {publicKey,privateKey}=await generateKeyPair('ES256',{extractable:true}), kid=crypto.randomUUID()
  fs.writeFileSync('/state/secrets.json',JSON.stringify({kid,pem:await exportPKCS8(privateKey),jwks:{keys:[{...await exportJWK(publicKey),kid,alg:'ES256',use:'sig'}]},bridge:crypto.randomBytes(32).toString('hex')}),{mode:0o600}); log('made secrets')
}
const s=JSON.parse(fs.readFileSync('/state/secrets.json','utf8'))
for(;;){ try{ if((await fetch(CONVEX+'/version')).ok&&fs.existsSync('/keys/admin_key')) break }catch{} await new Promise(r=>setTimeout(r,300)) }
log('convex is up')
const env={...process.env,CONVEX_SELF_HOSTED_URL:CONVEX,CONVEX_SELF_HOSTED_ADMIN_KEY:fs.readFileSync('/keys/admin_key','utf8').trim(),CI:'1'}
const cli=(...a)=>new Promise((ok,no)=>{ const k=spawn('node_modules/.bin/convex',a,{env}); let o=''; k.stdout.on('data',d=>o+=d); k.stderr.on('data',d=>o+=d); k.on('exit',c=>c?no(new Error(`convex ${a[0]} failed\n${o}`)):ok(o)) })
const check=on=>fs.writeFileSync('convex/check.ts',`export const check = ${on}\n`)
const load=async on=>{ check(on); const t=Date.now(); await cli('deploy','--typecheck=disable','--codegen=disable','-y'); log(`functions loaded, table check ${on?'on':'off'}, ${((Date.now()-t)/1e3).toFixed(1)}s`) }
const seen=()=>{ try{return JSON.parse(fs.readFileSync('/state/version.json','utf8'))}catch{return null} }
const mark=o=>fs.writeFileSync('/state/version.json',JSON.stringify(o))
async function open(){
  const kids=[...(fs.existsSync('node_modules/@anthropic-ai')?[['node',['bridge.mjs']]]:[])].map(([c,a])=>spawn(c,a,{stdio:'inherit',env:{...process.env,BRIDGE_SECRET:s.bridge}}))
  srv.close(); srv.closeAllConnections()
  kids.push(spawn('node_modules/.bin/next',['start','-p','3000'],{stdio:'inherit',env:process.env})); log('serving')
  for(const k of kids) k.on('exit',c=>{ log('child exited',c); process.exit(1) })
  for(const g of ['SIGTERM','SIGINT']) process.on(g,()=>{ kids.forEach(k=>k.kill(g)); setTimeout(()=>process.exit(0),500) })
}
for(const g of ['SIGTERM','SIGINT']) process.once(g,()=>setTimeout(()=>process.exit(0),600))
fs.writeFileSync('/tmp/env',[`JWKS=data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify(s.jwks)).toString('base64')}`,`BRIDGE_SECRET=${s.bridge}`,`APP_URL=http://app:3001`].join('\n'),{mode:0o600})
await cli('env','set','--force','--from-file','/tmp/env'); fs.rmSync('/tmp/env')
const was=seen()
const newest=fs.readdirSync('/backups').filter(f=>f.endsWith('.zip')).map(f=>'/backups/'+f).sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0]
const empty=/no tables/i.test(await cli('data').catch(e=>e.message))
if((was&&was.v>V)||(empty&&(was||newest))){
  if(was&&!was.backup) was.backup=newest
  log(empty?'no data, but this install had some':`data is from version ${was.v}, this is ${V}`)
  st=empty?{state:'older',title:'Your data is missing',text:'This install had data, and now there is none. This is expected after going back to an older version. Restore a backup to carry on.',detail:was?.backup??newest}:{state:'older',title:'This version is older than your data',text:`This is version ${V}, and your data was last opened by version ${was.v}. To go back, restore the backup made before that update. Anything since then is lost.`,detail:was.backup}
  act=async()=>{ st={state:'starting'}; try{ await load(false); await cli('import','--replace-all','-y',was?.backup??newest); log('restored',was?.backup??newest); await load(true); mark({v:V}); await open() }catch(e){ log(e.message); st={state:'failed',title:'Restoring failed',text:'Nothing was changed.',detail:e.message} } }
} else try{
  let backup=was?.backup
  if(was&&was.v<V){ backup=`/backups/before-${V}-${new Date().toISOString().replace(/\D/g,'').slice(0,14)}.zip`; const t=Date.now(); await cli('export','--path',backup); log('backed up in',Date.now()-t,'ms'); mark({v:V,backup}) }
  if(fs.existsSync('convert.mjs')){ await load(false); await (await import('./convert.mjs')).default(cli,log) }
  await load(true); mark({v:V,backup}); await open()
}catch(e){ log('NOT OPENING',e.message.slice(0,600)); st={state:'failed',title:`The update to version ${V} didn't finish`,text:'Nothing is lost: a backup was made just before it. Start the app again to retry, or go back to the version you had.',detail:e.message} }
