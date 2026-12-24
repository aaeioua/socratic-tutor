// PROTOTYPE, throwaway. One function, ask(), over two adapters: Claude Pro through the Agent SDK, and free OpenRouter models.
import {query} from '@anthropic-ai/claude-agent-sdk'
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
const H=import.meta.dirname
const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('CLAUDE')&&k!=='ANTHROPIC_API_KEY')),CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO:'1',CLAUDE_CODE_DISABLE_CURRENT_DATE:'1'}
// history: [{role,content}] owned by the app. session: {id} when the SDK keeps the history instead.
export async function ask({model,system,messages,onText=()=>{},session=null,effort='low',schema=null}){
  const t0=Date.now(); return model.includes('/')?openrouter({model,system,messages,onText,t0}):claude({model,system,messages,onText,session,effort,schema,t0})
}
async function claude({model,system,messages,onText,session,effort,schema,t0}){
  const last=messages.at(-1).content
  const opts={model,systemPrompt:system,tools:[],settingSources:[],strictMcpConfig:true,verbatimPrompts:true,includePartialMessages:true,maxTurns:schema?3:1,cwd:path.join(H,'empty'),env,effort,persistSession:!!session,pathToClaudeCodeExecutable:path.join(os.homedir(),'.local/bin/claude')}
  if(schema) opts.outputFormat={type:'json_schema',schema}
  let prompt=last
  if(session?.id) {opts.resume=session.id; if(session.fork) opts.forkSession=true}
  else if(messages.length>1) prompt=pack(messages)
  let text='',first=null,res=null
  for await(const m of query({prompt,options:opts})){
    if(m.type==='stream_event'&&m.event.type==='content_block_delta'&&m.event.delta.type==='text_delta'){first??=Date.now()-t0; text+=m.event.delta.text; onText(text)}
    if(m.type==='result') res=m
  }
  if(session) session.id=res.session_id
  const u=res.usage||{}
  return {text:text||res.result||'',data:res.structured_output,error:res.is_error?(res.result||res.subtype):null,
    meta:{model,first,ms:Date.now()-t0,in:u.input_tokens,cacheRead:u.cache_read_input_tokens,cacheWrite:u.cache_creation_input_tokens,out:u.output_tokens,cost:res.total_cost_usd,turns:res.num_turns}}
}
// The whole Thread as one user message, for when the app owns the history.
export function pack(ms){ return ms.slice(0,-1).map(m=>`<${m.role==='user'?'learner_turn':'your_reply'}>\n${m.content}\n</${m.role==='user'?'learner_turn':'your_reply'}>`).join('\n')+`\n\nThat is the Thread so far. Reply to this turn:\n\n${ms.at(-1).content}` }
const key=()=>fs.readFileSync(path.join(os.homedir(),'.config/socratic-tutor/openrouter.env'),'utf8').match(/OPENROUTER_API_KEY=["']?([^"'\s]+)/)[1]
async function openrouter({model,system,messages,onText,t0}){
  if(!model.endsWith(':free')) throw new Error('free models only')
  try{
    const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',signal:AbortSignal.timeout(+(process.env.LIMIT_MS||240000)),headers:{Authorization:'Bearer '+key(),'Content-Type':'application/json'},body:JSON.stringify({model,stream:true,max_tokens:12000,usage:{include:true},messages:[{role:'system',content:system},...messages]})})
    if(!r.ok) return {text:'',error:`HTTP ${r.status} ${(await r.text()).slice(0,200)}`,meta:{model,ms:Date.now()-t0}}
    let text='',buf='',first=null,u={},err=null; const dec=new TextDecoder()
    for await(const c of r.body){ buf+=dec.decode(c,{stream:true}); let i
      while((i=buf.indexOf('\n'))>=0){ const l=buf.slice(0,i).trim(); buf=buf.slice(i+1); if(!l.startsWith('data: {')) continue
        const d=JSON.parse(l.slice(6)); if(d.error) err=JSON.stringify(d.error).slice(0,200); if(d.usage) u=d.usage
        const x=d.choices?.[0]?.delta?.content; if(x){first??=Date.now()-t0; text+=x; onText(text)} } }
    return {text,error:err||(text?null:'empty reply'),meta:{model,first,ms:Date.now()-t0,in:u.prompt_tokens,out:u.completion_tokens,cost:u.cost}}
  }catch(e){return {text:'',error:String(e).slice(0,200),meta:{model,ms:Date.now()-t0}}}
}
