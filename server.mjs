// PROTOTYPE: node server.mjs, then open http://127.0.0.1:4178. Threads and flags are saved to runs/learner/.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
import {concepts,thread,turn} from './engine.mjs'
const H=import.meta.dirname, MODEL='claude-sonnet-5-6', live={}
const BF=path.join(H,'runs/blind.json'); if(!fs.existsSync(BF)) fs.writeFileSync(BF,JSON.stringify(Math.random()<.5)); const flip=JSON.parse(fs.readFileSync(BF)), DESIGN={A:flip?'socratic':'table',B:flip?'table':'socratic'}
const save=id=>{const x=live[id]; fs.writeFileSync(path.join(H,'runs/learner',id+'.json'),JSON.stringify({tutor:x.tutor,design:x.t.design,concept:x.t.state.concept.name,mode:x.t.state.mode,rows:x.rows,log:x.t.state.log,flags:x.flags,verdict:x.verdict},null,1))}
const view=t=>({mode:t.state.mode,concept:t.state.concept.name,parts:t.state.concept.parts.map((p,i)=>({text:p,status:t.state.parts[i].status})),open:!!t.state.open,tries:t.state.open?.tries??0,log:t.state.log,record:t.design==='table'})
const TYPE={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.woff2':'font/woff2'}
http.createServer(async(q,s)=>{ try{
  if(q.method==='GET'){ if(q.url==='/concepts') return s.end(JSON.stringify(concepts.hungerford.map(c=>({id:c.id,name:c.name}))))
    const f=path.join(H,'public',q.url==='/'?'index.html':path.normalize(q.url.split('?')[0])); if(!f.startsWith(path.join(H,'public'))||!fs.existsSync(f)) {s.statusCode=404;return s.end()}
    s.setHeader('content-type',TYPE[path.extname(f)]??'application/octet-stream'); return s.end(fs.readFileSync(f)) }
  let b=''; for await(const c of q) b+=c; const d=JSON.parse(b||'{}')
  if(q.url==='/reveal') return s.end(JSON.stringify(DESIGN))
  if(q.url==='/new'){ const id=`${new Date().toISOString().replace(/[:.]/g,'-')}-${d.tutor}`; const t=thread({design:DESIGN[d.tutor],model:MODEL,book:'hungerford',concept:concepts.hungerford.find(c=>c.id===d.concept),mode:d.mode}); t.session={}; live[id]={t,tutor:d.tutor,rows:[],flags:[],verdict:null}; return s.end(JSON.stringify({id,view:view(t)})) }
  const x=live[d.id]; if(!x) {s.statusCode=410;return s.end('{"error":"That Thread is gone because the server restarted. Start a new one."}')}
  if(q.url==='/flag'){ x.flags.push({row:d.row,flag:d.flag,note:d.note}); save(d.id); return s.end('{}') }
  if(q.url==='/verdict'){ x.verdict=d.text; save(d.id); return s.end('{}') }
  if(q.url==='/mode'){ x.t.state.mode=d.mode; return s.end(JSON.stringify({view:view(x.t)})) }
  if(q.url==='/turn'){ s.setHeader('content-type','application/x-ndjson'); const say=d.text??''
    const r=await turn(x.t,say,{button:!!d.button,open:!!d.open,onText:v=>s.write(JSON.stringify({text:v})+'\n')})
    x.rows.push({say:d.button?'[just tell me]':d.open?'[tutor starts]':say,reply:r.reply,error:r.error,judge:r.judge,move:r.move,calls:r.calls}); save(d.id)
    return s.end(JSON.stringify({done:true,row:x.rows.length-1,reply:r.reply,error:r.error,judge:r.judge,move:r.move,calls:r.calls,view:view(x.t)})+'\n') }
  s.statusCode=404; s.end()
 }catch(e){ console.error(e); s.statusCode=500; s.end(JSON.stringify({done:true,error:String(e)})+'\n') } }).listen(4178,'127.0.0.1',()=>console.log('http://127.0.0.1:4178'))
