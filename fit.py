# Fitting one shared set by EM with a prior. Truth varies between Concepts. Practice stops at mastery or 10 answers.
import numpy as np, sys
rng=np.random.default_rng(3); H=np.array([.2,.1,.2,.1])
def fwdbwd(O,M,J,pi,l,g,s):     # O answers, M mask, J judge index; g,s per judge
    n,T=O.shape; G=g[J]; S=s[J]
    e1=np.where(M,np.where(O==1,1-S,S),1.); e0=np.where(M,np.where(O==1,G,1-G),1.)
    a1=np.zeros((n,T)); a0=np.zeros((n,T)); c=np.zeros((n,T)); b1=np.ones((n,T)); b0=np.ones((n,T))
    x1=np.full(n,pi); x0=1-x1
    for t in range(T):
        if t: x1,x0=a1[:,t-1]+a0[:,t-1]*l,a0[:,t-1]*(1-l)
        u,v=x1*e1[:,t],x0*e0[:,t]; c[:,t]=u+v; a1[:,t]=u/c[:,t]; a0[:,t]=v/c[:,t]
    for t in range(T-2,-1,-1):
        u,v=e1[:,t+1]*b1[:,t+1]/c[:,t+1],e0[:,t+1]*b0[:,t+1]/c[:,t+1]
        b1[:,t]=u; b0[:,t]=l*u+(1-l)*v
    g1=a1*b1; g0=a0*b0
    xi=a0[:,:-1]*l*e1[:,1:]*b1[:,1:]/c[:,1:]
    return g1,g0,xi
def fit(O,M,J,nj,strength,h=H,it=60):
    pi,l=h[0],h[1]; g=np.full(nj,h[2]); s=np.full(nj,h[3])
    for _ in range(it):
        g1,g0,xi=fwdbwd(O,M,J,pi,l,g,s); m2=M[:,1:]
        pi=(g1[:,0].sum()+strength*h[0])/(len(O)+strength)
        l=(xi[m2].sum()+strength*h[1])/(g0[:,:-1][m2].sum()+strength)
        for j in range(nj):
            w=M&(J==j)
            g[j]=(g0[w&(O==1)].sum()+strength*h[2])/(g0[w].sum()+strength)
            s[j]=(g1[w&(O==0)].sum()+strength*h[3])/(g1[w].sum()+strength)
        g=np.clip(g,.01,.4); s=np.clip(s,.01,.3); l=min(max(l,.01),.5); pi=min(max(pi,.01),.9)
    return pi,l,g,s
def step(p,c,l,g,s):
    post=p*(1-s)/(p*(1-s)+(1-p)*g) if c else p*s/(p*s+(1-p)*(1-g)); return post+(1-post)*l
def gen(n,true,q,judge=0,T=10):      # practise under decision params q=(pi,l,g[],s[])
    O=np.zeros((n,T),int); M=np.zeros((n,T),bool); J=np.full((n,T),judge); wrong=done=0
    for i in range(n):
        d=np.clip(true*np.exp(rng.normal(0,.3,4)),.01,.6); k=rng.random()<d[0]; p=q[0]
        for t in range(T):
            o=rng.random()<((1-d[3]) if k else d[2]); O[i,t]=o; M[i,t]=True; p=step(p,o,q[1],q[2][judge],q[3][judge])
            if p>=.95: done+=1; wrong+=not k; break
            k=k or rng.random()<d[1]
    return O,M,J,wrong,done
def ll(O,M,J,q):
    tot=n=0
    for i in range(len(O)):
        p=q[0]
        for t in range(O.shape[1]):
            if not M[i,t]: break
            g,s=q[2][J[i,t]],q[3][J[i,t]]; pc=p*(1-s)+(1-p)*g; tot-=np.log(pc if O[i,t] else 1-pc); n+=1; p=step(p,O[i,t],q[1],g,s)
    return tot/n
def hand(nj=1): return (H[0],H[1],np.full(nj,H[2]),np.full(nj,H[3]))
R=60
if __name__=='__main__':
  print('A. PRIOR STRENGTH. better = % of 60 simulated Learners where the fit predicts new answers better than hand-set; gain = mean log-loss gain (x1000)')
  for tn,true in [('nearly right',np.array([.25,.12,.17,.12])),('lenient judge',np.array([.2,.1,.4,.1])),('strong Learner',np.array([.6,.25,.15,.05])),('struggling',np.array([.05,.05,.15,.25]))]:
    for n in (10,30,100):
      res={k:[] for k in (0,10,20,50)}; w={k:[0,0] for k in ('hand',0,10,20,50)}; na=0
      for r in range(R):
        O,M,J,a,b=gen(n,true,hand()); na+=M.sum(); Ot,Mt,Jt,_,_=gen(300,true,(1,0,np.array([.5]),np.array([.5])) if 0 else hand())
        w['hand'][0]+=a; w['hand'][1]+=b; base=ll(Ot,Mt,Jt,hand())
        for k in res:
          q=fit(O,M,J,1,k); res[k].append(base-ll(Ot,Mt,Jt,q)); x=gen(100,true,q); w[k][0]+=x[3]; w[k][1]+=x[4]
      print(f'{tn:15s} {n:3d} Concepts ~{na//R:3d} answers |',' | '.join(f'k={k}: better {100*np.mean(np.array(v)>0):3.0f}% gain {1000*np.mean(v):6.1f} wrong {100*w[k][0]/max(1,w[k][1]):2.0f}%' for k,v in res.items()),f"| hand wrong {100*w['hand'][0]/max(1,w['hand'][1]):2.0f}%")
  print('\nB. JUDGE CHANGES after 40 Concepts, from good (guess .12, slip .1) to lenient (guess .4, slip .1). 20 Concepts later:')
  good,bad=np.array([.2,.1,.12,.1]),np.array([.2,.1,.4,.1]); acc={}
  for r in range(R):
    A=gen(40,good,hand(2),0); B=gen(20,bad,hand(2),1)
    O=np.vstack([A[0],B[0]]);M=np.vstack([A[1],B[1]]);J=np.vstack([A[2],B[2]]); T=gen(300,bad,hand(2),1)
    qs={'hand-set':hand(2),'one guess/slip for all':(lambda q:(q[0],q[1],np.repeat(q[2],2),np.repeat(q[3],2)))(fit(O,M,J*0,1,20)),'guess/slip per judge':fit(O,M,J,2,20),'stale fit from old judge':(lambda q:(q[0],q[1],np.repeat(q[2],2),np.repeat(q[3],2)))(fit(A[0],A[1],A[2]*0,1,20))}
    for k,q in qs.items():
      x=gen(100,bad,q,1); a=acc.setdefault(k,[[],0,0,[]]); a[0].append(ll(T[0],T[1],T[2],q)); a[1]+=x[3]; a[2]+=x[4]; a[3].append(q[2][1])
  for k,a in acc.items(): print(f'{k:26s} log loss {np.mean(a[0]):.3f}  wrongly mastered {100*a[1]/max(1,a[2]):.0f}%  mastered {a[2]/R:.0f}/100  guess for new judge {np.mean(a[3]):.2f}')
