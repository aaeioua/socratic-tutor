# PROTOTYPE: mechanical checks. Do quotes exist on the cited page? Cycles? Links pointing backwards in the book?
import json,sys,re,glob; from lib import *
norm=lambda s:re.sub(r'[^a-z0-9]+',' ',re.sub(r'[*_\\$]','',s.lower())).strip()
for f in sorted(glob.glob(str(H/'runs/*.json'))):
    d=json.load(open(f)); m=d.get('meta')
    if not m: continue
    a,b=m['range']; src=m['src']; base=(H/f'text/{m["book"]}') if src=='lite' else H.parent/'parsed/hungerford-ch8'
    tx={i:norm((base/f'p{i:03d}.md').read_text()) for i in range(a,b+1)}; allt=' '.join(tx.values())
    def q(quote,pg):
        k=norm(quote or ''); pg=pg if isinstance(pg,list) else [pg]
        if not k: return 'none'
        if any(k in tx.get(int(p),'') for p in pg if str(p).isdigit()): return 'page'
        return 'elsewhere' if k in allt else 'missing'
    from collections import Counter
    cs=d.get('concepts') or json.load(open(H/f'runs/{m["mode"].split(":")[1]}.json'))['concepts']; ids={c['id']:i for i,c in enumerate(cs)}
    L=[(l['from'],l['to']) for l in d['links']]; g={}
    for x,y in L: g.setdefault(x,[]).append(y)
    def cyc():
        st={}
        def v(n):
            st[n]=1
            for k in g.get(n,[]):
                if st.get(k)==1 or (k not in st and v(k)): return True
            st[n]=2; return False
        return any(v(n) for n in list(g) if n not in st)
    red=0
    for x,y in L:
        seen=set(); stk=[k for k in g[x] if k!=y]
        while stk:
            n=stk.pop()
            if n==y: red+=1; break
            if n not in seen: seen.add(n); stk+=g.get(n,[])
    print(f'{f.split("/")[-1][:-5]:26} concepts {len(cs):3} quotes {dict(Counter(q(c.get("quote"),c.get("pages")) for c in d.get("concepts",[])))} | links {len(L):3} quotes {dict(Counter(q(l.get("quote"),l.get("page")) for l in d["links"]))} cycle={cyc()} backwards={sum(ids.get(x,0)>ids.get(y,0) for x,y in L)} unknown={sum(x not in ids or y not in ids for x,y in L)} shortcut={red}')
