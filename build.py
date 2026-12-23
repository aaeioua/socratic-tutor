# Haiku's 8 extra links are left out: all are implied by a longer path.
# PROTOTYPE: build judge.html from the runs. Contains short quotes from a copyrighted book, so it stays outside the repo.
import json,glob,random
L=lambda t:json.load(open(t)); fine=L('runs/h-sonnet-fine1.json'); coarse=L('runs/h-sonnet-coarse.json'); goal=L('goals/g-sonnet.json')
U={}
for f in ['runs/h-sonnet-fine1.json']+[f for f in sorted(glob.glob('runs/L-*.json')) if 'haiku' not in f]:
    for l in L(f)['links']: U.setdefault((l['from'],l['to']),{k:l[k] for k in('from','to','why','page','quote')})
k=lambda x:int(x[1:]); links=sorted(U.values(),key=lambda l:(k(l['to']),k(l['from'])))
slim=lambda d:[{x:c.get(x) for x in('id','name','shows','question','section','pages')} for c in d['concepts']]
D={'fine':slim(fine),'coarse':slim(coarse),'links':links,'goal':{'text':goal['meta']['goal'],'concepts':slim(goal),'links':goal['links'],'assumed':goal['assumed']},'earlier':fine['earlier']}
open('judge.html','w').write(open('judge-src.html').read().replace('/*DATA*/null',json.dumps(D,ensure_ascii=False).replace('</','<\\/')))
print(len(links),'links to judge')
