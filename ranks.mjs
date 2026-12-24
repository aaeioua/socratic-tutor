// Collects every method's ranked pages into runs/ranks.json
import fs from 'node:fs'; import {CORPORA,stemQuery,rrf,uniq,outline,bookOf} from './lib.mjs'; import {find} from './kw.mjs'; import {questions} from './questions.mjs'
const J=f=>fs.existsSync('runs/'+f)?JSON.parse(fs.readFileSync('runs/'+f)):null
const kw=J('kw.json'), asks={sonnet:J('ask-claude-sonnet-5-6.json'),haiku:J('ask-claude-haiku-5-5.json'),notoc:J('ask-claude-sonnet-5-6-notoc.json')}, loops={hl:J('loop-claude-sonnet-5-6-hl.json'),j:J('loop-claude-sonnet-5-6-j.json')}
for(const f of fs.readdirSync('runs').filter(f=>/^free-.*\.json$/.test(f))) asks[f.slice(0,-5)]=Object.fromEntries(Object.entries(J(f).d).map(([k,v])=>['j/'+k,{data:v}]))
const emb=['leaf','granite','gemma','gemma-hl'].map(n=>J(`emb-${n}.json`)?.out).filter(Boolean)
const out={}
await Promise.all(CORPORA.flatMap(c=>questions.map(async x=>{ const key=`${c}/${x.id}`, src=`${c==='j'?'j':'hl'}/${x.id}`, o=out[key]={...kw[key]}
  for(const [n,a] of Object.entries(asks)){ const d=a?.[src]?.data; if(!d) continue
    const ls=await Promise.all((d.queries||[]).slice(0,3).map(q=>find(c+'_page','stemt',stemQuery(String(q)),20))); o[n]=rrf(...ls).slice(0,20); o[n+'_first']=ls[0]||[]; o[n+'_plus_raw']=rrf(...ls,o.stemt_page).slice(0,20)
    o.sec??={}; o.sec[n]=(d.sections||[]).map(Number) }
  if(c!=='hv'){ o.loop=loops[c]?.[key]?.pages||[]; o.loop_req=loops[c]?.[key]?.requests }
  if(c!=='hv') for(const m of ['sonnet-5-6','haiku-5-5']){ const f=J(`final-claude-${m}-on.json`)?.[key]; if(f){ const pg=l=>uniq((l||[]).map(k=>+k.split('.')[0])); o['final_'+m]=f.pages||[]; o['look1_'+m]=pg(f.shown[0]); o['look12_'+m]=pg(f.shown.flat()) } }
  for(const e of emb) Object.assign(o,e[key]||{})
  for(const n of ['leaf','granite','gemma']) if(o[n]){ o['hyb_'+n]=rrf(o.stemt_page,o[n]).slice(0,20); if(o.sonnet) o['hybre_'+n]=rrf(o.sonnet,o[n]).slice(0,20) } })))
fs.writeFileSync('runs/ranks.json',JSON.stringify(out)); console.log(Object.keys(out).length,Object.keys(out['j/q01']).join(' '))
