# PROTOTYPE, throwaway. Are plain-word quotes from the vision model's text found, with a position, in OCR of an image-only scan?
import json,re,os,random
random.seed(1)
M=os.path.expanduser('~/socratic-tutor-materials')
ocr=json.load(open(f'{M}/processing-trial/out/ocr.json'))
norm=lambda s:re.findall(r'[a-z]+',s.lower())
hit=near=tot=0; miss=[]
for i in range(41):
    f=f'{M}/parsed/hungerford-ch8/p{259+i}.md'
    if not os.path.exists(f): continue
    s=re.sub(r'\$\$.*?\$\$',' § ',open(f).read(),flags=re.S); s=re.sub(r'\$[^$]*\$',' § ',s)
    runs=[r for r in re.split(r'[§|#*\d()\[\]=]+',s)]
    c=[]
    for r in runs:
        w=norm(r)
        for j in range(0,len(w)-6,7): c.append(w[j:j+7])
    c=random.sample(c,min(12,len(c)))
    words=[(w,it) for k,it in enumerate(ocr[i]['items']) for w in norm(it[0])]
    page=[w for w,_ in words]
    for q in c:
        tot+=1
        if any(page[k:k+7]==q for k in range(len(page)-6)): hit+=1; continue
        best=max((sum(a==b for a,b in zip(page[k:k+7],q)) for k in range(max(1,len(page)-6))),default=0)
        if best>=5: near+=1
        else: miss.append((259+i,' '.join(q),best))
print('quotes',tot,'exact',hit,'5+ of 7 words in place',near,'not found',len(miss)); print(*miss[:8],sep='\n')
