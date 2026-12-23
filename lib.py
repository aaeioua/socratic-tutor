# PROTOTYPE, throwaway. Shared bits: load text, call a model, parse JSON.
import json,os,re,subprocess,time,pathlib,urllib.request,urllib.error
H=pathlib.Path(__file__).parent
def outline(book):
    o=json.load(open(H/f'text/{book}-outline.json')); return [(x['level'],x['title'],x['pageIndex']+1) for x in o]
def pages(book,a,b,src='lite'):
    d=H/f'text/{book}' if src=='lite' else H.parent/'parsed/hungerford-ch8'
    return '\n'.join(f'<page n="{i}">\n{re.sub(r"!\[\]\(.*?\)","",(d/f"p{i:03d}.md").read_text())}\n</page>' for i in range(a,b+1))
def claude(model,system,prompt):
    env={k:v for k,v in os.environ.items() if not k.startswith('CLAUDE') and k!='ANTHROPIC_API_KEY'}
    t=time.time()
    r=subprocess.run(['claude','-p','--model',model,'--output-format','json','--tools','','--setting-sources','','--strict-mcp-config','--no-session-persistence','--system-prompt',system],input=prompt,capture_output=True,text=True,env=env,cwd=H/'empty',timeout=900)
    try: x=json.loads(r.stdout)
    except Exception: return None,{'err':(r.stdout+r.stderr)[-600:]}
    if isinstance(x,list): x=[y for y in x if y.get('type')=='result'][0]
    u=x.get('usage',{}); return x.get('result') or '',{'s':round(time.time()-t,1),'cost':x.get('total_cost_usd'),'in':u.get('input_tokens',0)+u.get('cache_creation_input_tokens',0)+u.get('cache_read_input_tokens',0),'out':u.get('output_tokens'),'turns':x.get('num_turns'),'err':x.get('is_error'),'models':list((x.get('modelUsage') or {}))}
def openrouter(model,system,prompt,max_tokens=30000,timeout=600):
    assert model.endswith(':free')
    key=re.search(r'OPENROUTER_API_KEY=["\']?([^"\'\s]+)',open(os.path.expanduser('~/.config/socratic-tutor/openrouter.env')).read())[1]
    t=time.time(); body={'model':model,'max_tokens':max_tokens,'messages':[{'role':'system','content':system},{'role':'user','content':prompt}]}
    q=urllib.request.Request('https://openrouter.ai/api/v1/chat/completions',json.dumps(body).encode(),{'Authorization':'Bearer '+key,'Content-Type':'application/json'})
    try: d=json.load(urllib.request.urlopen(q,timeout=timeout))
    except urllib.error.HTTPError as e: return None,{'err':f'HTTP {e.code} '+e.read()[:300].decode('utf8','replace'),'s':round(time.time()-t,1)}
    except Exception as e: return None,{'err':repr(e)[:300],'s':round(time.time()-t,1)}
    if 'choices' not in d: return None,{'err':str(d)[:300],'s':round(time.time()-t,1)}
    c=d['choices'][0]; u=d.get('usage',{})
    return c['message'].get('content') or '',{'s':round(time.time()-t,1),'cost':u.get('cost'),'in':u.get('prompt_tokens'),'out':u.get('completion_tokens'),'finish':c.get('finish_reason'),'models':[d.get('model')]}
def call(model,system,prompt): return (openrouter if ':free' in model else claude)(model,system,prompt)
def parse(txt):
    m=re.search(r'\{.*\}',txt or '',re.S)
    if not m: return None
    s=m[0]
    for f in (lambda s:s, lambda s:re.sub(r'\\(?!["\\/bfnrtu])',r'\\\\',s), lambda s:re.sub(r',\s*([}\]])',r'\1',re.sub(r'\\(?!["])',r'\\\\',s))):
        try: return json.loads(f(s),strict=False)
        except Exception: pass
    return None
