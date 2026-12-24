// PROTOTYPE. Compares ways of choosing review dates on simulated Learners. Every rate here is invented.
// A Concept has 3 Parts, each with its own true memory. A review asks one question on one Part.
import {DefaultScheduler,Rating} from 'ts-fsrs'
const day=864e5,T0=Date.UTC(2027,0,1,12),D=d=>new Date(T0+d*day)
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
const norm=r=>Math.sqrt(-2*Math.log(1-r()))*Math.cos(2*Math.PI*r())
// True memory: recall is 90% after S days. A success stretches S more the closer it was to being forgotten.
const recall=(p,d)=>1/(1+(d-p.t)/(9*p.S))
const hit=(p,d)=>{const R=recall(p,d);p.S*=1+Math.min(4,2*(1-R)/.1);p.t=d}
const relearn=(p,d)=>{p.S=Math.max(2,p.S*.3);p.t=d}
const mkF=async v=>{const s=await DefaultScheduler({version:v,desiredRetention:.9,enableShortTerm:false,learningSteps:[],relearningSteps:[],enableFuzz:false,maximumInterval:180})
  return {start:d=>{const c=s.review({card:s.newCard({now:D(d)}),grade:Rating.Good,now:D(d)}).card;return{c,due:Math.max(d+1,(c.dueAt-T0)/day)}},
          next:(x,ok,d)=>{x.c=s.review({card:x.c,grade:ok?Rating.Good:Rating.Again,now:D(d)}).card;x.due=Math.max(d+1,(x.c.dueAt-T0)/day)}}}
const ladder=(steps,miss)=>({start:d=>({i:0,due:d+steps[0]}),next:(x,ok,d)=>{x.i=ok?Math.min(steps.length-1,x.i+1):miss(x.i);x.due=d+steps[x.i]}})
const M={ 'no review':{start:()=>({due:1e9}),next(){}},
 'every 30 days':ladder([30],()=>0), 'every 90 days':ladder([90],()=>0),
 'list 5/25/90/180, miss: start':ladder([5,25,90,180],()=>0),
 'list 5/25/90/180, miss: back one':ladder([5,25,90,180],i=>Math.max(0,i-1)),
 'list 7/30/90/180, miss: start':ladder([7,30,90,180],()=>0),
 'FSRS-6':await mkF('FSRS-6'),'FSRS-7':await mkF('FSRS-7')}
const last=a=>a[a.length-1]
export function sim(m,{S0,seed,cap=5,order='overdue',perPart=false,spill=0,gap=[150,185],openP=.4,N=130,days=365,onePer=false}){
  const r=rng(seed),cs=[];let qs=0,opens=0,rec=0,n=0,full=0,maxQ=0,after=[]
  for(let d=0;d<days;d++){
    const away=d>=gap[0]&&d<gap[1]
    if(!away&&r()<openP){opens++
      const due=cs.flatMap(c=>c.k.filter(k=>k.due<=d).map(k=>({c,k})))
      const key={overdue:({k})=>k.due, risk:({c,k})=>k.due-(d-k.due)*0+ (k.due-k.last)/(d-k.last+.01)*1e4, safest:({k})=>-(k.due-k.last)/(d-k.last+.01), short:({k})=>k.due-k.last}[order]
      due.sort((a,b)=>key(a)-key(b)); if(onePer){const seen=new Set(),u=due.filter(({c})=>!seen.has(c)&&seen.add(c));due.length=0;due.push(...u)}; maxQ=Math.max(maxQ,due.length)
      for(const {c,k} of due.slice(0,cap)){
        const cand=k.part!=null?[k.part]:c.p.map((_,i)=>i).sort((a,b)=>c.asked[a]-c.asked[b]); const i=cand[0],p=c.p[i]
        const know=r()<recall(p,d), right=r()<(know?.9:.1), ok=r()<(right?.97:.05); qs++
        if(know)hit(p,d);else if(ok&&!know){} ; if(!ok){ relearnMaybe(p,know,d); qs+=1.5 }
        if(spill) c.p.forEach((q,j)=>{if(j!==i&&r()<spill&&r()<recall(q,d))hit(q,d)})
        c.asked[i]=d; m.next(k,ok,d); k.last=d }
      // new Concepts, mastered the day they are taught
      if(d<182&&cs.length<N) for(let j=0;j<2&&cs.length<N;j++){const c={p:[0,1,2].map(()=>({S:S0*Math.exp(.7*norm(r)),t:d})),asked:[d,d+.1,d+.2]};c.k=perPart?[0,1,2].map(part=>({...m.start(d),part,last:d})):[{...m.start(d),last:d}];cs.push(c)}
    }
    if(d>=90)for(const c of cs){const R=c.p.map(p=>recall(p,d));rec+=R[0]+R[1]+R[2];n+=3;full+=R[0]*R[1]*R[2]}
  }
  return{perWeek:qs/52,rec:rec/n,maxQ,perConcept:qs/cs.length}}
function relearnMaybe(p,know,d){ if(!know) relearn(p,d) }
export {M}
const avg=(a,k)=>a.reduce((s,x)=>s+x[k],0)/a.length
const K=40, run=(m,o)=>{const a=Array.from({length:K},(_,i)=>sim(m,{seed:i+1,...o}));return{q:avg(a,'perWeek'),r:avg(a,'rec'),mx:avg(a,'maxQ'),pc:avg(a,'perConcept')}}
const show=(n,rs)=>console.log(n.padEnd(36),rs.map(x=>`${(100*x.r).toFixed(0)}% ${x.q.toFixed(1)}/wk`.padEnd(16)).join(''))
if(process.argv[2]!=='x'){
console.log('A. method; true recall averaged over days 90-365, questions a week. Learner forgets fast / average / slowly');for(const [n,m] of Object.entries(M))show(n,[2,6,20].map(S0=>run(m,{S0,cap:99})))
console.log('\nB. same, a question also helps the other Parts half the time');for(const [n,m] of Object.entries(M))show(n,[2,6,20].map(S0=>run(m,{S0,cap:99,spill:.5})))
console.log('\nC. a schedule for each Part');for(const n of ['list 5/25/90/180, miss: start','FSRS-6'])show(n,[2,6,20].map(S0=>run(M[n],{S0,cap:99,perPart:true})))
console.log('\nD. most offered at once, with a five-week break; longest list seen');for(const cap of [3,5,10,99])console.log(String(cap).padEnd(4),[2,6,20].map(S0=>{const x=run(M['list 5/25/90/180, miss: start'],{S0,cap});return`${(100*x.r).toFixed(0)}% ${x.q.toFixed(1)}/wk list ${x.mx.toFixed(0)}`.padEnd(26)}).join(''))
console.log('\nE. order when only 5 (then 3) are offered');for(const cap of [5,3])for(const o of ['overdue','safest','risk','short'])console.log((cap+' '+o).padEnd(12),[2,6,20].map(S0=>{const x=run(M['list 5/25/90/180, miss: start'],{S0,cap,order:o});return`${(100*x.r).toFixed(1)}% ${x.q.toFixed(1)}/wk list ${x.mx.toFixed(0)}`.padEnd(26)}).join(''))
}
