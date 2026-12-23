# PROTOTYPE detector: longest run of consecutive text-layer lines whose words are absent from the output.
# Only counts words seen 3+ times in the book, which drops OCR junk.
import re,subprocess,pathlib,collections
from check import PG
W=lambda s: re.findall(r'[a-z]{4,}',s.lower())
def longest(book,vocab,p,md):
    t=subprocess.run(['pdftotext','-layout' if 0 else '-raw','-f',str(p),'-l',str(p),f'{book}.pdf','-'],capture_output=True,text=True).stdout
    have=set(W(md)); run=best=0; at=''
    for l in t.split('\n'):
        w=[x for x in W(l) if x in vocab]
        if len(w)<3: continue
        if sum(x in have for x in w)/len(w)<.5: run+=1; best,at=(run,l) if run>best else (best,at)
        else: run=0
    return best,at
V={b:{w for w,c in collections.Counter(W(open(f'tmp/{b}.txt').read())).items() if c>=(3 if b!='lecun' else 2)} for b in PG}
if __name__=='__main__':
    for t in ['lite-text','mineru-auto','mineru-ocr','docling','docling-ocr','haiku','free-particle']:
        r={}
        for b,ps in PG.items():
            for i,p in enumerate(ps,1):
                f=pathlib.Path(f'pages-md/{t}/{b}-{i}.md')
                if f.exists(): r[f'{b} {p}']=longest(b,V[b],p,f.read_text())[0]
        if r: print(t.ljust(14),len(r),'pages, runs of 2+ missing lines:',{k:v for k,v in r.items() if v>=2})
    r={p:longest('hungerford',V['hungerford'],p,f.read_text())[0] for p in range(259,300) if (f:=pathlib.Path(f'out/ch8/h-{p}.md')).exists()}
    print('ch8 rest',len(r),'pages:',{k:v for k,v in r.items() if v>=2})
    for k in (1,2,3):
        f=pathlib.Path(f'out/retry{k}/h-292.md')
        if f.exists(): print('retry',k,'of p. 292: missing run',longest('hungerford',V['hungerford'],292,f.read_text())[0])
