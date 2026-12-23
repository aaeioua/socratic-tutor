# PROTOTYPE: read one page image with a Claude model through Claude Code (Pro subscription)
import sys,json,base64,subprocess,os,time,concurrent.futures as cf,pathlib
model,tag,*only=sys.argv[1:]
P="""Transcribe this textbook page to Markdown, exactly as printed.
- All maths in LaTeX: $...$ inline, $$...$$ displayed. Keep every bar, subscript, superscript and symbol.
- Use # headings for section titles, and tables for tables (operation tables included).
- For a figure, write [Figure: one-sentence description], then its caption as printed.
- Follow reading order: finish the left column before the right.
- Leave out running headers, page numbers and copyright lines.
- If something can't be read, write [unreadable]. Never guess or complete the text.
Output only the transcription."""
os.makedirs('tmp/empty',exist_ok=True)
env={k:v for k,v in os.environ.items() if not k.startswith('CLAUDE') and k!='ANTHROPIC_API_KEY'}
def go(a):
    f,tag=a; os.makedirs(f'out/{tag}',exist_ok=True)
    img=base64.b64encode(f.read_bytes()).decode()
    msg={"type":"user","message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":img}},{"type":"text","text":P}]}}
    t=time.time()
    r=subprocess.run(['claude','-p','--model',model,'--input-format','stream-json','--output-format','stream-json','--verbose','--tools','','--setting-sources','','--strict-mcp-config','--no-session-persistence','--system-prompt','You transcribe page images.'],input=json.dumps(msg)+'\n',capture_output=True,text=True,env=env,cwd='tmp/empty',timeout=280)
    res=[json.loads(l) for l in r.stdout.splitlines() if l.startswith('{')]; res=[x for x in res if x.get('type')=='result']
    if not res: return f.stem,'FAIL',r.stdout[-300:]+r.stderr[-300:]
    x=res[0]; b,n=f.stem.rsplit('-',1); n=str(int(n))
    pathlib.Path(f'out/{tag}/{b}-{n}.md').write_text(x.get('result') or ''); json.dump({'s':time.time()-t,'cost':x.get('total_cost_usd'),'usage':x.get('usage'),'err':x.get('is_error'),'models':list((x.get('modelUsage') or {}))},open(f'out/{tag}/{b}-{n}.meta.json','w'))
    return f.stem,round(time.time()-t,1),x.get('total_cost_usd'),x.get('is_error'),list((x.get('modelUsage') or {}))
T=[259,261,266,267,270,274,283,288,291,292]
fs=[f for f in sorted(pathlib.Path('ch8/pages').glob('*.png')) if int(f.stem[2:]) not in T]
J=[(f,'ch8') for f in fs]+[(pathlib.Path('ch8/pages/h-292.png'),f'retry{k}') for k in (1,2,3)]
with cf.ThreadPoolExecutor(6) as ex:
    for r in ex.map(go,J): print(*r,flush=True)
