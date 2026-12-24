# Every pair of mastered answer runs up to length 7 (one Part, the strictest case for the probability), every interleaving: does a merge ever lose mastery?
from itertools import product,combinations
from mergesim import step,P0
def end(seq):
    p=P0;m=False
    for c in seq: p=step(p,c); m=(p>=.95 and c) or (m and c)
    return bool(m)
def tail(seq): # stop at first mastery, as practice does
    return end(seq) and not any(end(seq[:i]) for i in range(len(seq)))
runs=[s for n in range(1,8) for s in product((0,1),repeat=n) if tail(s)]
bad=tot=0
for A in runs:
    for B in runs:
        n=len(A)+len(B)
        for pos in combinations(range(n),len(A)):
            ps=set(pos);a=iter(A);b=iter(B); tot+=1
            if not end([next(a) if i in ps else next(b) for i in range(n)]): bad+=1
print('runs',len(runs),'merges',tot,'lost mastery',bad)
p=P0
print('estimate after 1,2,3 passes from the start:',[round(p:=step(p,1),2) for _ in range(3)])
# Same, but also counting Concepts lost and regained after first mastery, up to length 6.
runs=[s for n in range(1,7) for s in product((0,1),repeat=n) if end(s)]
bad=tot=0
for A in runs:
    for B in runs:
        n=len(A)+len(B)
        for pos in combinations(range(n),len(A)):
            ps=set(pos);a=iter(A);b=iter(B); tot+=1
            if not end([next(a) if i in ps else next(b) for i in range(n)]): bad+=1
print('any mastered run: runs',len(runs),'merges',tot,'lost mastery',bad)
