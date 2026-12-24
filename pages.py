# PROTOTYPE: crop three pages of Judson (GNU FDL) and find the boxes of the cited lines, as percentages of the crop.
import subprocess,re,json,os,html
PDF=os.path.expanduser('~/socratic-tutor-materials/textbooks/judson-open/aata-20220728.pdf')
DPI=140; out={}
CITES={'125def':(137,'A subgroup H','right and left cosets are precisely'),'125ex':(137,'Example 10.2','permu'),'125thm':(137,'Theorem 10.3','3. For all'),
'126grp':(138,'If N is a normal','N . Our first task'),'126wd':(138,'Proof. The group operation on','representative. Let'),'76lag':(88,'Theorem 6.10','of elements in H must divide')}
for p in (88,137,138):
    x=subprocess.run(['pdftotext','-bbox-layout','-f',str(p),'-l',str(p),PDF,'-'],capture_output=True,text=True).stdout
    L=[]
    for m in re.finditer(r'<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</line>',x,re.S):
        L.append((*map(float,m.groups()[:4]),html.unescape(' '.join(re.findall(r'<word[^>]*>(.*?)</word>',m[5])))))
    x0=min(l[0] for l in L)-14; x1=max(l[2] for l in L)+14; y0=min(l[1] for l in L)-14; y1=max(l[3] for l in L)+14
    k=DPI/72; n=p-12
    subprocess.run(['pdftoppm','-r',str(DPI),'-f',str(p),'-l',str(p),'-gray','-png','-singlefile','-x',str(int(x0*k)),'-y',str(int(y0*k)),'-W',str(int((x1-x0)*k)),'-H',str(int((y1-y0)*k)),PDF,f'pages/{n}'])
    subprocess.run(['magick',f'pages/{n}.png','-quality','55',f'pages/{n}.webp']); os.remove(f'pages/{n}.png')
    out[n]={'ratio':(y1-y0)/(x1-x0),'cites':{}}
    for key,(pp,a,b) in CITES.items():
        if pp!=p: continue
        i=next((i for i,l in enumerate(L) if a in l[4]),None); j=next((j for j,l in enumerate(L) if b in l[4] and (i is None or j>=i)),None)
        if i is None or j is None: print('MISSING',key,i,j,[l[4][:60] for l in L]); continue
        ys0=min(l[1] for l in L[i:j+1]); ys1=max(l[3] for l in L[i:j+1]); xs0=min(l[0] for l in L[i:j+1]); xs1=max(l[2] for l in L[i:j+1])
        out[n]['cites'][key]=[round(100*(xs0-x0)/(x1-x0),2),round(100*(ys0-y0)/(y1-y0),2),round(100*(xs1-xs0)/(x1-x0),2),round(100*(ys1-ys0)/(y1-y0),2)]
json.dump(out,open('pages.json','w'),indent=1); print(json.dumps(out))
