// PROTOTYPE. The app's internal address (3001, never published). Convex posts a turn, text streams back.
import http from 'node:http'; import fs from 'node:fs'
fs.mkdirSync('/tmp/empty',{recursive:true})
const FAKE=fs.readFileSync('fake-reply.txt','utf8')
http.createServer(async(req,res)=>{
  if(req.headers.authorization!==`Bearer ${process.env.BRIDGE_SECRET}`){ res.writeHead(401).end(); return }
  let b=''; for await(const c of req) b+=c
  const {model,system,prompt}=JSON.parse(b); const gone=new AbortController(); res.on('close',()=>gone.abort())
  res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','X-Accel-Buffering':'no'}); res.flushHeaders()
  const t0=Date.now(); console.log('[bridge] ask',model)
  try{
    if(model==='fake'){ // about 60 tokens a second, in uneven bursts
      for(const w of FAKE.match(/\S+\s*/g)){ if(gone.signal.aborted) throw new Error('caller went away'); res.write(w); await new Promise(r=>setTimeout(r,Math.random()<0.05?120:14)) }
    } else {
      const {query}=await import('@anthropic-ai/claude-agent-sdk'); let first=null,r=null
      for await(const m of query({prompt,options:{model,systemPrompt:system,tools:[],settingSources:[],strictMcpConfig:true,includePartialMessages:true,maxTurns:1,cwd:'/tmp/empty',effort:'low',persistSession:false,abortController:gone}})){
        if(m.type==='stream_event'&&m.event.type==='content_block_delta'&&m.event.delta.type==='text_delta'){ first??=Date.now()-t0; res.write(m.event.delta.text) }
        if(m.type==='result') r=m
      }
      console.log('[bridge]',model,'first',first,'ms, total',Date.now()-t0,'ms',r?.is_error?'ERROR '+(r.result||r.subtype):'ok')
      if(r?.is_error){ res.destroy(); return }
    }
    res.end(); console.log('[bridge] done',Date.now()-t0,'ms')
  }catch(e){ console.log('[bridge] failed',Date.now()-t0,'ms',String(e).slice(0,300)); res.destroy() }
}).listen(3001,'0.0.0.0')
