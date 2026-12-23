# PROTOTYPE: split every parser's output into pages, then write viewer data
import json,zipfile,pathlib,re,subprocess,sys
from check import PG,ref,words,recall
R=pathlib.Path('.'); M=R/'pages-md'
def put(tag,b,i,t): (M/tag).mkdir(parents=True,exist_ok=True); (M/tag/f'{b}-{i}.md').write_text(t)
def block(k):
    c=k.get('content') or ''; t=k['type']
    if isinstance(c,dict) or isinstance(c,list): c=json.dumps(c,ensure_ascii=False)
    if t in('header','footer','page_number'): return ''
    if t=='paragraph_title' or t=='doc_title': return c if c.startswith('#') else '## '+c
    cap='\n\n'.join(x.get('content','') for x in (k.get('captions') or [])+(k.get('footnotes') or []) if isinstance(x,dict))
    if t=='equation' and not c.lstrip().startswith('$$'): c='$$\n'+c.strip().strip('$')+'\n$$'
    if t in('image','chart') and not c: c='[figure: image kept, nothing read]'
    return (c+'\n\n'+cap).strip()
for tag in ['mineru-auto','mineru-ocr']:
    for z in (R/'out'/tag).glob('*/*.zip'):
        b=z.parent.name; d=json.loads(zipfile.ZipFile(z).read('structured_content.json'))
        for p in d['pages']: put(tag,b,p['page_idx']+1,'\n\n'.join(x for x in map(block,p['blocks']) if x))
dj=[(t,f) for t in ['docling','docling-ocr'] for f in (R/'out'/t).glob('*/*.json')]
if dj:
    code="""
import sys,pathlib
from docling_core.types.doc import DoclingDocument
for a in sys.argv[1:]:
    tag,f=a.split('=',1); f=pathlib.Path(f); d=DoclingDocument.load_from_json(f); b=f.parent.name
    o=pathlib.Path('pages-md',tag); o.mkdir(parents=True,exist_ok=True)
    for n in d.pages: (o/f'{b}-{n}.md').write_text(d.export_to_markdown(page_no=n,image_placeholder='[figure: image kept, nothing read]'))
"""
    subprocess.run(['venv-docling/bin/python','-c',code,*[f'{t}={f}' for t,f in dj]],check=True)
for t in ['lite-text','haiku','free-particle']:
    for f in (R/'out'/t).glob('*.md'): b,i=f.stem.rsplit('-',1); put(t,b,int(i),f.read_text())
img={'hungerford':'%02d','lecun':'%d','judson':'%d'}
out=[]
for b,ps in PG.items():
    for i,p in enumerate(ps,1):
        r=ref(b,i); o={}
        for t in ['lite-text','mineru-auto','mineru-ocr','docling','docling-ocr','haiku','free-particle']:
            f=M/t/f'{b}-{i}.md'
            if f.exists(): x=f.read_text(); o[t]={'md':x,'prose':round(recall(r,words(x)),2)}
        out.append({'book':b,'page':p,'img':f'pages/{b}-{img[b]%i}.png','out':o})
(R/'data.js').write_text('window.DATA='+json.dumps(out,ensure_ascii=False)+';')
print(len(out),{t:sum(t in x['out'] for x in out) for t in ['lite-text','mineru-auto','mineru-ocr','docling','docling-ocr','haiku','free-particle']})
