# PROTOTYPE: ask a model to grade every proposed link: must / helps / no
import json,glob,sys; from lib import *; import prompts as P
tag,model=sys.argv[1:]; base=json.load(open(H/'runs/h-sonnet-fine1.json')); n={c['id']:c for c in base['concepts']}
E=sorted({(l['from'],l['to']) for f in ['runs/h-sonnet-fine1.json','runs/L-sonnet-a.json','runs/L-sonnet-b.json','runs/L-opus.json'] for l in json.load(open(H/f))['links']},key=lambda e:(int(e[1][1:]),int(e[0][1:])))
c='\n'.join(f'{x["id"]}: {x["name"]}. {x["shows"]} Test question: {x["question"]}' for x in base['concepts'])
pr=f"""A tutor will use these prerequisite links to decide what must be secure before teaching something. Grade each proposed link "from A to B":
- "must": a learner who does not have A cannot make sense of what B says, or cannot answer B's test question.
- "helps": A is used somewhere, for example in a proof step or one example, but a learner without A could still understand what B says and answer its test question.
- "no": wrong or reversed.

Concepts:
{c}

Proposed links:
{chr(10).join(f'{a}>{b}' for a,b in E)}

The chapter:
{pages('hungerford',259,299,'vision')}

Return {{"grades": {{"c1>c2": "must", ...}}}} with every proposed link graded."""
txt,meta=call(model,P.SYS,pr); d=parse(txt); d['meta_']=meta; json.dump(d,open(H/f'runs/G-{tag}.grades','w'),indent=1)
from collections import Counter; print(tag,len(E),Counter(d['grades'].values()),meta); print({k:v for k,v in d['grades'].items() if v!='must'})
