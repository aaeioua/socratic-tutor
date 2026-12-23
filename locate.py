# PROTOTYPE: give each paragraph of a vision transcription a box, by matching its prose to the PDF text layer's lines
import re,subprocess,html,json,sys,pathlib
from check import PG
def toks(s): return re.findall(r'[a-z]{4,}',s.lower())
def lines(b,i):
    x=subprocess.run(['pdftotext','-bbox-layout','-f',str(i),'-l',str(i),f'sub-{b}.pdf','-'],capture_output=True,text=True).stdout
    W=float(re.search(r'page width="([\d.]+)"',x)[1]); H=float(re.search(r'height="([\d.]+)"',x)[1]); L=[]
    for m in re.finditer(r'<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</line>',x,re.S):
        L.append(([float(m[k]) for k in (1,2,3,4)],toks(html.unescape(' '.join(re.findall(r'>([^<]+)</word>',m[5]))))))
    return W,H,L
def locate(md,W,H,L):
    out=[]
    for para in re.split(r'\n\s*\n',md):
        prose=re.sub(r'\$\$.*?\$\$|\$[^$]*\$',' ',para,flags=re.S); t=toks(prose)
        if len(t)<5 or para.startswith('['): continue
        S=set(t); best=(0,None)
        hit=[(len([w for w in l if w in S]),len(l)) for _,l in L]
        for a in range(len(L)):           # contiguous run of lines with the best F1 against the paragraph
            h=n=0
            for z in range(a,min(a+45,len(L))):
                h+=hit[z][0]; n+=hit[z][1]
                if n>2.2*len(t)+8: break
                f=2*min(h,len(t))/(n+len(t))
                if f>best[0]: best=(f,(a,z))
        if best[1]:
            bs=[L[k][0] for k in range(best[1][0],best[1][1]+1) if L[k][1]]
            out.append({'f':round(best[0],2),'box':[min(b[0] for b in bs)/W,min(b[1] for b in bs)/H,max(b[2] for b in bs)/W,max(b[3] for b in bs)/H],'text':para[:60]})
    return out
if __name__=='__main__':
    tot=ok=0; res={}
    for b,ps in PG.items():
        for i,p in enumerate(ps,1):
            f=pathlib.Path(f'out/haiku/{b}-{i}.md'); r=locate(f.read_text(),*lines(b,i)); res[f'{b}-{i}']=r
            g=sum(x['f']>=.7 for x in r); tot+=len(r); ok+=g; print(b,p,f'{g}/{len(r)}',[ (x['f'],x['text'][:40]) for x in r if x['f']<.7][:3])
    print('located',ok,'of',tot); json.dump(res,open('boxes.json','w'))
