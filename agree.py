# PROTOTYPE: how far do independent link sets on the same Concept list agree?
import json,glob,os,itertools
base=json.load(open('runs/h-sonnet-fine1.json')); n={c['id']:c['name'] for c in base['concepts']}
S={'oneshot':base['links']}
for f in sorted(glob.glob('runs/L-*.json')): S[os.path.basename(f)[:-5]]=json.load(open(f))['links']
S={k:{(l['from'],l['to']):l for l in v} for k,v in S.items()}
for a,b in itertools.combinations(S,2):
    i=len(S[a].keys()&S[b].keys()); print(f'{a:11} {b:11} shared {i:2} of {len(S[a])}/{len(S[b])}  F1 {2*i/(len(S[a])+len(S[b])):.2f}  reversed {sum((y,x) in S[b] for x,y in S[a])}')
U={}
for k,v in S.items():
    for e in v: U.setdefault(e,[]).append(k)
from collections import Counter
print('union',len(U),'by votes',sorted(Counter(len(v) for v in U.values()).items(),reverse=True))
for e,v in sorted(U.items(),key=lambda x:(-len(x[1]),int(x[0][1][1:]))): print(len(v),f'{n[e[0]]} -> {n[e[1]]}',' | ',S[v[0]][e]['why'],'' if len(v)>3 else v)
