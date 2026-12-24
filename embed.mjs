// node embed.mjs <leaf|granite|gemma> <threads> <corpora>. Saves top-20 pages per question by exact cosine, plus timings.
import fs from 'node:fs'; import {pipeline} from '@huggingface/transformers'
import {chunks,sectionOf,uniq} from './lib.mjs'; import {questions} from './questions.mjs'
const [,,name,threads,cs]=process.argv
const M={leaf:{id:'MongoDB/mdbr-leaf-ir',dtype:'q8',pooling:'mean',q:t=>'Represent this sentence for searching relevant passages: '+t,d:(s,t)=>s+'\n'+t},
 granite:{id:'ibm-granite/granite-embedding-97m-multilingual-r2',file:'model_quint8_avx2',pooling:'cls',q:t=>t,d:(s,t)=>s+'\n'+t},
 gemma:{id:'onnx-community/embeddinggemma-2-ONNX',dtype:'q4',pooling:'mean',q:t=>'task: question answering | query: '+t,d:(s,t)=>`title: ${s} | text: ${t}`}}[name]
const f=await pipeline('feature-extraction',M.id,{...(M.dtype?{dtype:M.dtype}:{model_file_name:M.file,dtype:'fp32'}),session_options:{intraOpNumThreads:+threads}})
const enc=async ts=>(await f(ts,{pooling:M.pooling,normalize:true})).tolist()
const cache=new Map(), out={}, stat={}
const qv={}; let t0=Date.now(); for(const x of questions){ qv[x.id]=(await enc([M.q(x.q)]))[0]; qv[x.id+'on']=(await enc([M.q(`${x.q} (${x.on})`)]))[0] } stat.msPerQuery=(Date.now()-t0)/80
let n=0,t1=Date.now()
for(const c of cs.split(',')){ const ch=chunks(c), txt=ch.map(x=>M.d(sectionOf(c,x.page).join(' > '),x.text)); const todo=uniq(txt.filter(t=>!cache.has(t))).sort((a,b)=>a.length-b.length)
  for(let i=0;i<todo.length;i+=8){ const b=todo.slice(i,i+8); (await enc(b)).forEach((v,k)=>cache.set(b[k],v)); n+=b.length; if(i%200===0) console.log(name,c,i,'/',todo.length,((Date.now()-t1)/1e3|0)+'s') }
  const rank=v=>uniq(txt.map((t,i)=>[ch[i].page,cache.get(t).reduce((s,a,k)=>s+a*v[k],0)]).sort((a,b)=>b[1]-a[1]).map(x=>x[0])).slice(0,20)
  for(const x of questions) out[`${c}/${x.id}`]={[name]:rank(qv[x.id]),[name+'_on']:rank(qv[x.id+'on'])}
  stat.chunks=n; stat.sec=(Date.now()-t1)/1e3; stat.rssMB=process.memoryUsage().rss/1e6|0; fs.writeFileSync(`runs/emb-${name}${process.env.SUF||""}.json`,JSON.stringify({stat,out})); console.log(name,c,'done',stat) }
