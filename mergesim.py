# PROTOTYPE: merging two duplicate Concepts by replaying their results in time order. Does a merge take mastery away or give it?
import numpy as np
rng=np.random.default_rng(1); P0,L,G,S=.2,.1,.2,.1
def step(p,c):
    post=p*(1-S)/(p*(1-S)+(1-p)*G) if c else p*S/(p*S+(1-p)*(1-G)); return post+(1-post)*L
def replay(log,parts):            # log: (time,part,ok); mastery is kept through passes, lost on a miss
    p=P0; ok=set(); m=False
    for _,k,c in sorted(log):
        p=step(p,c); ok=ok|{k} if c else ok-{k}
        m=(p>=.95 and ok>=parts) or (m and c)
    return m,p
def make(parts,t0,span,know,maxn,stop=True):
    log=[];ps=sorted(parts)
    for i in range(maxn):
        _,_=0,0; done={k for _,k,c in log if c}
        last={k:c for _,k,c in log}; need=[k for k in ps if not last.get(k)]
        k=need[0] if need else ps[i%len(ps)]
        log.append((t0+span*rng.random()*.001+i*span/maxn,k,rng.random()<(1-S if know else G)))
        if stop and replay(log,parts)[0]: break
    return log
def trial(same,ov,ka,kb,N=6000):
    r={}
    for _ in range(N):
        A={0,1,2}; B=A if same else {0,1,3}     # Parts after matching: all shared, or two of three
        la=make(A,0,10,ka,rng.integers(1,12)); lb=make(B,0 if ov else 20,10,kb,rng.integers(1,12))
        a,b=replay(la,A)[0],replay(lb,B)[0]; m=replay(la+lb,A|B)[0]
        r.setdefault((a,b),[]).append(m)
    return {k:(len(v),f'{100*np.mean(v):.0f}%') for k,v in sorted(r.items())}
if __name__=="__main__":
  for same in(True,False):
      for ov in(False,True):
          for ka,kb in((1,1),(0,0),(1,0)): print('all Parts shared' if same else '2 of 3 shared','interleaved' if ov else 'one after other',(ka,kb),'(A mastered, B mastered): cases, merged is mastered',trial(same,ov,ka,kb))
