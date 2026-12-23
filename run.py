# PROTOTYPE: python3 run.py <tag> <model> <book> <first> <last> <src> oneshot:<size> | links:<tag of concepts>
import sys,json; from lib import *; import prompts as P
tag,model,book,a,b,src,mode=sys.argv[1:]; a,b=int(a),int(b); ch=pages(book,a,b,src)
if mode.startswith('oneshot'):
    ol='\n'.join(f'{"  "*(l-1)}{t} (page {p})' for l,t,p in outline(book) if p<=b and l<=3); pr=P.oneshot(mode.split(':')[1],ol,ch)
else: pr=P.links(json.load(open(H/f'runs/{mode.split(":")[1]}.json'))['concepts'],ch)
txt,meta=call(model,P.SYS,pr); d=parse(txt); (H/f'runs/{tag}.raw.txt').write_text(txt or '')
if d is None: print(tag,'FAILED',meta,(txt or '')[-300:]); sys.exit(1)
d['meta']=meta|{'model':model,'mode':mode,'src':src,'book':book,'range':[a,b]}
json.dump(d,open(H/f'runs/{tag}.json','w'),indent=1,ensure_ascii=False)
print(tag,len(d.get('concepts',[])),'concepts',len(d.get('links',[])),'links',len(d.get('earlier',[])),'earlier',meta)
