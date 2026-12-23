# PROTOTYPE: same prompt and pages through free OpenRouter models. Openly licensed Judson pages only.
import sys,json,base64,os,time,re,pathlib,urllib.request,urllib.error,concurrent.futures as cf
P=re.search(r'P="""(.*?)"""',open('vision.py').read(),re.S)[1]
key=re.search(r'OPENROUTER_API_KEY=["\']?([^"\'\s]+)',open(os.path.expanduser('~/.config/socratic-tutor/openrouter.env')).read())[1]
def go(a):
    time.sleep(8)
    model,tag,i=a; img=base64.b64encode(open(f'pages/judson-{i}.png','rb').read()).decode(); t=time.time()
    body={'model':model,'max_tokens':12000,'messages':[{'role':'user','content':[{'type':'text','text':P},{'type':'image_url','image_url':{'url':'data:image/png;base64,'+img}}]}]}
    q=urllib.request.Request('https://openrouter.ai/api/v1/chat/completions',json.dumps(body).encode(),{'Authorization':'Bearer '+key,'Content-Type':'application/json'})
    try: d=json.load(urllib.request.urlopen(q,timeout=75))
    except urllib.error.HTTPError as e: return tag,i,'HTTP',e.code,e.read()[:160]
    except Exception as e: return tag,i,'ERR',str(e)[:160]
    if 'choices' not in d: return tag,i,'ERR',str(d)[:200]
    c=d['choices'][0]; x=c['message'].get('content') or ''; pathlib.Path('out',tag).mkdir(exist_ok=True); pathlib.Path('out',tag,f'judson-{i}.md').write_text(x)
    return tag,i,round(time.time()-t,1),'s',c.get('finish_reason'),len(x),d.get('usage',{}).get('completion_tokens')
jobs=[(a.split('=')[1],a.split('=')[0],int(i)) for a in sys.argv[2:] for i in sys.argv[1].split(',')]
with cf.ThreadPoolExecutor(1) as ex:
    for r in ex.map(go,jobs): print(*r,flush=True)
