# PROTOTYPE: python3 recipe.py <tag> <model> <book> <first> <last>
import sys,json,signal; from lib import *; import prompts2 as P
tag,model,book,a,b=sys.argv[1:]; a,b=int(a),int(b)
ol='\n'.join(f'{"  "*(l-1)}{t} (page {p})' for l,t,p in outline(book) if p<=b and l<=3)
def h(*_): print(tag,'TIMEOUT'); sys.exit(1)
signal.signal(signal.SIGALRM,h); signal.alarm(280)
txt,meta=call(model,P.SYS,P.recipe(ol,pages(book,a,b))); d=parse(txt)
if d is None: print(tag,'FAILED',str(meta)[:300]); sys.exit(1)
d['meta']=meta|{'model':model,'mode':'recipe','src':'lite','book':book,'range':[a,b]}; json.dump(d,open(H/f'runs/{tag}.json','w'),indent=1,ensure_ascii=False)
n={c['id']:c['name'] for c in d['concepts']}; print('##',tag,meta)
for c in d['concepts']: print(' ',c['id'],c['section'],c['name'],'|',c['shows'])
for s in('must','helps'): print(' ',s+':','; '.join(f"{l['from']}>{l['to']}" for l in d['links'] if l.get('strength')==s))
print('  earlier:','; '.join(f"{e['name']} [{e['section']}]" for e in d['earlier']))
