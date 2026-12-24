import numpy as np
rng=np.random.default_rng(1)
H=(.2,.1,.2,.1)
def step(p,c,q=H):
    _,l,g,s=q
    post=p*(1-s)/(p*(1-s)+(1-p)*g) if c else p*s/(p*s+(1-p)*(1-g))
    return post+(1-post)*l
print('passes in a row from the prior:',end=' ')
for q in [H,(.2,.1,.28,.17)]:
    p=q[0]; out=[]
    for _ in range(6): p=step(p,1,q); out.append(round(p,3))
    print(q,out)
def seq(s,q=H):
    p=q[0]; o=[]
    for ch in s: p=step(p,ch=='1',q); o.append(round(p,3))
    return o
for s in ['0111','01111','00111','001111','1110','11101','111011','111110','1111101','1011','10111']: print(s,seq(s))
# Fixed knowledge. ktype: parts known. Judge: fp passes wrong, fn fails right
def run(rule,K,known,fp,fn,maxq=12,q=H,pr=.9,pw=.1):
    parts=['u']*K; last=[-1]*K; p=q[0]; pp=[q[0]]*K
    for t in range(1,maxq+1):
        if rule=='any': i=0 if rng.random()<.5 else rng.integers(K)   # questions bunch on one part
        else:
            u=[i for i in range(K) if parts[i]=='u']; n=[i for i in range(K) if parts[i]!='p']
            if rule=='perpart': n=[i for i in range(K) if pp[i]<.95]
            i=u[0] if u else min(n or range(K),key=lambda j:last[j])
        last[i]=t
        ok=rng.random()<(pr if known[i] else pw); ok=rng.random()<((1-fn) if ok else fp)
        parts[i]='p' if ok else 's'; p=step(p,ok,q); pp[i]=step(pp[i],ok,q)
        if rule in('any','bkt'): m=p>=.95
        elif rule=='parts': m=p>=.95 and all(x=='p' for x in parts)
        elif rule=='perpart': m=all(x>=.95 for x in pp)
        if m: return t
    return 99
print('\nrule, judge(fp,fn), learner -> median questions to mastery, % mastered within 5, 8, 12')
N=20000
for fp,fn in [(.05,.03),(.2,.1),(.35,.1)]:
  for name,kf in [('knows all',lambda K:[1]*K),('all but one part',lambda K:[1]*(K-1)+[0]),('knows none',lambda K:[0]*K)]:
    for rule in ['any','bkt','parts','perpart']:
        Ks=rng.choice([2,3,4],N,p=[.2,.5,.3])
        def kn(K):
            k=kf(K); rng.shuffle(k); return k
        t=np.array([run(rule,K,kn(K),fp,fn) for K in Ks])
        print((fp,fn),f'{name:17s}{rule:8s}',int(np.median(t)),[round(100*np.mean(t<=m)) for m in(5,8,12)])
