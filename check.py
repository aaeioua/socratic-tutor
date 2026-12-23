# PROTOTYPE: does each output still contain the page's prose? Compares 4+ letter words with the PDF's own text layer.
import re,subprocess,pathlib,collections,sys
PG={'hungerford':[259,261,266,267,270,274,283,288,291,292],'lecun':[1,2,3,6],'judson':[44,45,59,88,141,148]}
STOP=re.compile(r'copyright|cengage|learning reserves|all rights|coursesmart|macmillan|editorial review|suppressed',re.I)
def words(t): 
    t=re.sub(r'-\s*\n\s*','',t.replace('\u00ad\n','').replace('\u00ad','')); t=re.sub(r'\$\$.*?\$\$|\$[^$\n]*\$',' ',t,flags=re.S)
    return collections.Counter(re.findall(r'[a-z]{4,}',re.sub(r'</?(?:sup|sub|table|tr|td|th|u|b|i|br|p|div|img|thead|tbody)(?: [^<>]*)?/?>|\\[a-z]+',' ',t.lower())))
def ref(b,i):
    t=subprocess.run(['pdftotext','-f',str(i),'-l',str(i),f'sub-{b}.pdf','-'],capture_output=True,text=True).stdout
    return words('\n'.join(l for l in t.split('\n') if not STOP.search(l)))
def recall(r,o): return sum(min(c,o[w]) for w,c in r.items())/max(1,sum(r.values()))
if __name__=='__main__':
    tags=[t for t in ['lite-text','mineru-auto','mineru-ocr','docling','docling-ocr','haiku','free-particle'] if list(pathlib.Path('pages-md',t).glob('*.md')) or list(pathlib.Path('out',t).glob('*.md'))]
    print('%-16s'%'page',*['%12s'%t for t in tags])
    for b,ps in PG.items():
        for i,p in enumerate(ps,1):
            r=ref(b,i); row=[]
            for t in tags:
                f=next((f for f in [pathlib.Path('pages-md',t,f'{b}-{i}.md'),pathlib.Path('out',t,f'{b}-{i}.md')] if f.exists()),None)
                row.append('%12s'%(f'{recall(r,words(f.read_text())):.2f}' if f else '-'))
            print('%-16s'%f'{b} {p}',*row)
