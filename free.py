# PROTOTYPE: one free model on Judson chapter 10, up to N spaced attempts, each with a hard wall-clock limit
import sys,json,time,signal; from lib import *; import prompts as P
m,tries,limit=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); tag='j10-free-'+m.split('/')[1].split(':')[0]
ch=pages('judson',137,144); ol='\n'.join(f'{"  "*(l-1)}{t} (page {p})' for l,t,p in outline('judson') if p<=144 and l<=3); pr=P.oneshot('fine',ol,ch)
class TO(Exception): pass
def h(*_): raise TO()
signal.signal(signal.SIGALRM,h)
for i in range(tries):
    signal.alarm(limit)
    try: txt,meta=openrouter(m,P.SYS,pr,timeout=limit)
    except TO: txt,meta=None,{'err':f'no answer in {limit}s'}
    signal.alarm(0); d=parse(txt)
    if txt: (H/f'runs/{tag}.raw.txt').write_text(txt)
    print(time.strftime('%H:%M:%S'),m,'OK' if d else 'FAIL',len(d.get('concepts',[])) if d else '',len(d.get('links',[])) if d else '',str(meta)[:260],flush=True)
    if d:
        d['meta']=meta|{'model':m,'mode':'oneshot:fine','src':'lite','book':'judson','range':[137,144]}; json.dump(d,open(H/f'runs/{tag}.json','w'),indent=1,ensure_ascii=False); break
    if i<tries-1: time.sleep(25)
