# Parts rule variants. Also: Learner who learns from explanations, with passes right after one either counted or not.
import numpy as np
rng=np.random.default_rng(2); H=(.2,.1,.2,.1)
def step(p,c,q=H):
    _,l,g,s=q
    post=p*(1-s)/(p*(1-s)+(1-p)*g) if c else p*s/(p*s+(1-p)*(1-g))
    return post+(1-post)*l
def run(need2,count_taught,K,known,fp,fn,maxq=12,teach=0.,recall=.85):
    known=list(known); need=[1]*K; last=[-1]*K; p=H[0]; taught=[False]*K; t=0
    while t<maxq:
        t+=1
        fresh=[i for i in range(K) if last[i]<0]; un=[i for i in range(K) if need[i]>0]
        i=fresh[0] if fresh else min(un or range(K),key=lambda j:last[j])
        for just in (False,True):
            last[i]=t
            pr=(.9 if known[i] else (recall if just else .1)); ok=rng.random()<pr; ok=rng.random()<((1-fn) if ok else fp)
            counts=(not just) or (not ok) or count_taught
            if counts:
                p=step(p,ok); need[i]=max(0,need[i]-1) if ok else (2 if need2 else 1)
                if p>=.95 and not any(need): return t,sum(known)==K
            if ok or not teach or just: break
            if rng.random()<teach: known[i]=1      # the explanation sticks
            t+=1                                    # then a question straight after it
    return 99,sum(known)==K
def table(teach,variants,N=12000):
    for fp,fn in [(.05,.03),(.2,.1),(.35,.1)]:
      for name,kf in [('knows all',lambda K:[1]*K),('all but one part',lambda K:[1]*(K-1)+[0]),('knows none',lambda K:[0]*K)]:
        for v in variants:
            r=[]
            for K in rng.choice([2,3,4],N,p=[.2,.5,.3]):
                k=kf(K); rng.shuffle(k); r.append(run(*v,K,k,fp,fn,teach=teach,maxq=20))
            t=np.array([a for a,_ in r]); good=np.array([b for _,b in r]); d=t<99
            print((fp,fn),f'{name:17s} miss needs two={v[0]!s:5} count taught={v[1]!s:5}','median',int(np.median(t)),'mastered in 5/8/12',[round(100*np.mean(t<=m)) for m in(5,8,12)],
                  f'of those mastered, missing a part: {100*np.mean(~good[d]) if d.any() else 0:.0f}%')
print('FIXED KNOWLEDGE'); table(0,[(False,True),(True,True)])
print('\nEXPLANATIONS STICK HALF THE TIME'); table(.5,[(False,True),(False,False),(True,False)])
