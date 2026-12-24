import {spawnSync,execSync} from 'node:child_process'; import fs from 'node:fs'; import {ConvexHttpClient} from 'convex/browser'
const TAG='26984c6a3edad03fda0d181642f0eb25b1107ed2'
export function up(name,port,tag=TAG){ try{execSync(`podman rm -f ${name} 2>/dev/null; podman volume rm -f ${name} 2>/dev/null`)}catch{}
  execSync(`podman run -d --name ${name} -p 127.0.0.1:${port}:3210 -v ${name}:/convex/data -e DISABLE_BEACON=true -e CONVEX_CLOUD_ORIGIN=http://127.0.0.1:3210 -e CONVEX_SITE_ORIGIN=http://127.0.0.1:3211 -e RUST_LOG=warn ghcr.io/convex/convex-backend:${tag}`)
  for(let i=0;i<100;i++){ try{ execSync(`curl -sf http://127.0.0.1:${port}/version`); break }catch{ execSync('sleep .3') } }
  const key=execSync(`podman exec ${name} ./generate_admin_key.sh`).toString().trim().split('\n').at(-1); fs.writeFileSync(`../out/${name}.json`,JSON.stringify({url:`http://127.0.0.1:${port}`,key})) }
export const inst=n=>JSON.parse(fs.readFileSync(`../out/${n}.json`))
export function cli(name,args,cwd='.'){ const i=inst(name),t=Date.now(); const r=spawnSync(process.cwd()+'/node_modules/.bin/convex',args,{cwd,encoding:'utf8',env:{...process.env,CI:'1',CONVEX_SELF_HOSTED_URL:i.url,CONVEX_SELF_HOSTED_ADMIN_KEY:i.key}}); return {ok:!r.status,s:(Date.now()-t)/1e3,out:(r.stdout+r.stderr).trim()} }
export function db(name){ const i=inst(name),c=new ConvexHttpClient(i.url); c.setAdminAuth(i.key); return {m:(f,a={})=>c.function(f,undefined,a), url:i.url} }
export const vol=n=>execSync(`podman exec ${n} du -sm /convex/data | cut -f1`).toString().trim()+' MB'
export const mem=n=>execSync(`podman stats --no-stream --format '{{.MemUsage}}' ${n}`).toString().trim()
