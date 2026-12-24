# PROTOTYPE, throwaway. Read each picture through Claude Code; save after every request.
import json,base64,subprocess,os,time,pathlib,concurrent.futures as cf
P="""This is a photo of a learner's handwritten answer. Transcribe exactly what is written.
- Maths in LaTeX with $...$. Keep one written line per output line, in reading order.
- The learner may have made mistakes. Copy every mistake as written: never correct, complete or tidy anything.
- Leave out crossed-out writing.
- Where you can't read something, or are unsure of a symbol, write [?] in its place. Never guess.
Output only the transcription."""
Q={r['i']:r['question'] for r in json.load(open('data/rows.json'))}
env={k:v for k,v in os.environ.items() if not k.startswith('CLAUDE') and k!='ANTHROPIC_API_KEY'}
def go(j):
    tag,model,kind,withq,i=j; out=pathlib.Path(f'runs/{tag}/{i:03d}.json')
    if out.exists(): return
    out.parent.mkdir(exist_ok=True); p=P+(f'\n\nThe question they were answering:\n{Q[i]}' if withq else '')
    img=base64.b64encode(open(f'img/{kind}/{i:03d}.jpg','rb').read()).decode()
    msg={"type":"user","message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":img}},{"type":"text","text":p}]}}
    t=time.time()
    try: r=subprocess.run(['claude','-p','--model',model,'--input-format','stream-json','--output-format','stream-json','--verbose','--tools','','--setting-sources','','--strict-mcp-config','--no-session-persistence','--system-prompt','You transcribe handwriting.'],input=json.dumps(msg)+'\n',capture_output=True,text=True,env=env,cwd='empty',timeout=90)
    except subprocess.TimeoutExpired: print(tag,i,'TIMEOUT'); return
    x=[json.loads(l) for l in r.stdout.splitlines() if l.startswith('{')]; x=[y for y in x if y.get('type')=='result']
    if not x or x[0].get('is_error'): print(tag,i,'FAIL',(r.stdout+r.stderr)[-300:]); return
    x=x[0]; out.write_text(json.dumps({'text':x['result'],'s':time.time()-t,'cost':x['total_cost_usd'],'models':list(x.get('modelUsage') or {})},ensure_ascii=False))
ids=[int(p.stem) for p in sorted(pathlib.Path('img/clean').glob('*.jpg'))]; sm=[int(p.stem) for p in sorted(pathlib.Path('img/smudge').glob('*.jpg'))]
H,S='claude-haiku-5-5','claude-sonnet-5-6'
jobs=[(t,m,k,q,i) for t,m,k,q in[('haiku-clean',H,'clean',0),('haiku-clean-q',H,'clean',1),('haiku-photo',H,'photo',0),('sonnet-photo',S,'photo',0)] for i in ids]+[(t,m,'smudge',0,i) for t,m in[('haiku-smudge',H),('sonnet-smudge',S)] for i in sm]
t=time.time()
with cf.ThreadPoolExecutor(12) as ex: list(ex.map(go,jobs))
print('took',round(time.time()-t))
import statistics as st
for tag in dict.fromkeys(j[0] for j in jobs):
    d=[json.load(open(f)) for f in sorted(pathlib.Path('runs/'+tag).glob('*.json'))]
    if d: print(tag,len(d),'median s',round(st.median(x['s'] for x in d),1),'mean $',round(st.mean(x['cost'] for x in d),5),d[0]['models'])
for i in ids:
    print(f'\n##### {i}')
    for tag in dict.fromkeys(j[0] for j in jobs):
        f=pathlib.Path(f'runs/{tag}/{i:03d}.json')
        if f.exists(): print(f'[{tag}]',' // '.join(l for l in json.load(open(f))['text'].splitlines() if l.strip()))
