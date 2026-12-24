// PROTOTYPE: keep trying free models, one request at a time each, until two have answered all cases or time runs out.
import fs from 'node:fs'; import {execFileSync} from 'node:child_process'; import {promisify} from 'node:util'; import {execFile} from 'node:child_process'
const X=promisify(execFile), models=['particle-ai/particle-1:free','z-ai/glm-5.3:free','google/gemma-4-31b-it:free','prime-intellect/intellect-4:free','nvidia/nemotron-3.5-lightning:free'], cases=['wrong','bad_reason','right','stalled','pushback','tell_typed','new','no_reason','other_way','fact','why','tell']
const end=Date.now()+100*60e3, res={}; let spent=0,done=0; const sleep=ms=>new Promise(r=>setTimeout(r,ms))
await Promise.all(models.map(async m=>{ res[m]={ok:[],busy:0,timeouts:0,other:0}; const R=res[m]; let i=0
  while(i<cases.length&&Date.now()<end&&spent<55&&done<2){ const tag=`free-${m.split('/')[1].replace(':free','')}-${cases[i]}`
    await X('node',['runcases.mjs',tag,m,'judson','table',cases[i]],{env:{...process.env,LIMIT_MS:'120000'}}).catch(()=>{}); let o; try{o=JSON.parse(fs.readFileSync(`runs/${tag}.json`))[0]}catch{o={error:'crash'}}
    if(!o.error){R.ok.push({case:cases[i],kind:o.kind,right:o.ok,s:o.calls.map(c=>Math.round(c.ms/1000)),n:o.calls.length});spent+=o.calls.length;i++;await sleep(5000)}
    else if(/429/.test(o.error)){R.busy++;await sleep(240e3)} else if(/Timeout/i.test(o.error)){R.timeouts++;spent++;if(R.timeouts>=4)break;await sleep(120e3)} else {R.other++;R.last=o.error.slice(0,150);if(R.other>=3)break;await sleep(120e3)} }
  if(i>=cases.length) done++; fs.writeFileSync('runs/freewatch.json',JSON.stringify(res,null,1)) }))
fs.writeFileSync('runs/freewatch.json',JSON.stringify(res,null,1)); for(const [m,r] of Object.entries(res)) console.log(m,'answered',r.ok.length,'judged right',r.ok.filter(o=>o.right).length,'busy',r.busy,'timeouts',r.timeouts,'other',r.other,r.last??'')
