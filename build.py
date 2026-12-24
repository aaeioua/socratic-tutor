# PROTOTYPE: put the Concepts and page images into one HTML file.
import json,base64,os
T=os.path.expanduser('~/socratic-tutor-materials/')
C=json.load(open(T+'tutor-turn-trial/concepts-judson.json')); need={c['id']:[] for c in C}
for ch in ('06','10','11'):
    for l in json.load(open(T+f'concept-map-trial/runs/R-j{ch}-sonnet.json'))['links']:
        if l['strength']=='must': need[f"{int(ch)}.{l['to']}"].append(f"{int(ch)}.{l['from']}")
# links to earlier chapters, from the "earlier" lists, attached by hand
for a,bs in {'10.c1':['6.c1'],'10.c3':['6.c3'],'11.c3':['10.c1'],'11.c4':['10.c3'],'11.c6':['10.c3'],'11.c7':['10.c3'],'11.c8':['10.c3']}.items():
    need[a]+=[b for b in bs if b not in need[a]]
data=[{'id':c['id'],'name':c['name'].replace("Aₙ, n ≥ 5","Aₙ"),'parts':c['parts'],'question':c['question'],'needs':need[c['id']]} for c in C]
pages=json.load(open('pages.json')); img={k:'data:image/webp;base64,'+base64.b64encode(open(f'pages/{k}.webp','rb').read()).decode() for k in pages}
h=open('src.html').read()
for k,v in (('/*DATA*/',data),('/*PAGES*/',pages),('/*IMG*/',img)): h=h.replace(k,json.dumps(v,ensure_ascii=False))
open('index.html','w').write(h); print(len(h))
