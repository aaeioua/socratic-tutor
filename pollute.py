# PROTOTYPE. Do answers from reviews distort the shared BKT fit? Reviews: 3 after mastery, some knowledge forgotten by then.
import numpy as np, sys
import fit as F
F.rng=np.random.default_rng(int(sys.argv[1])); rng=F.rng; H=F.hand(); true=np.array([.25,.12,.17,.12]); R=20
for keep in (.95,.85,.7):
  acc={k:[[],[],0,0,[]] for k in ('hand-set','fit up to first mastery','fit on everything')}
  for r in range(R):
    n=60; O,M,J,_,_=F.gen(n,true,H); T=O.shape[1]; O2=np.hstack([O,np.zeros((n,6),int)]); M2=np.hstack([M,np.zeros((n,6),bool)]); J2=np.zeros_like(O2)
    for i in range(n):
      L=M[i].sum(); p=H[0]
      for t in range(L): p=F.step(p,O[i,t],H[1],H[2][0],H[3][0])
      if p<.95: continue
      t=L
      for _ in range(3):
        know=rng.random()<keep; o=rng.random()<((1-true[3]) if know else true[2]); O2[i,t]=o; M2[i,t]=1; t+=1
        if not o: O2[i,t]=rng.random()<1-true[3]; M2[i,t]=1; t+=1   # relearned, asked again
    for k,q in (('hand-set',H),('fit up to first mastery',F.fit(O,M,J,1,50)),('fit on everything',F.fit(O2,M2,J2,1,50))):
      a=acc[k]; a[0].append(q[3][0]); a[1].append(q[2][0]); x=F.gen(150,true,q); a[2]+=x[3]; a[3]+=x[4]; a[4].append(x[1].sum()/max(1,x[4]))
  for k,a in acc.items(): print(f'keep {keep:.2f}  {k:26s} slip {np.mean(a[0]):.3f} guess {np.mean(a[1]):.3f}  wrongly mastered {100*a[2]/max(1,a[3]):.0f}%  mastered {a[3]/R/1.5:.0f}/100  answers per mastered Concept {np.mean(a[4]):.1f}')
