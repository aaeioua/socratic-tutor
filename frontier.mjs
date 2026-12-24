// PROTOTYPE. Recall reached for the same number of questions: one date per Concept or per Part, fixed list or FSRS. Args: S0 spill
import {DefaultScheduler,Rating} from 'ts-fsrs'
import {sim} from './schedule.mjs'
const S0=+process.argv[3],spill=+process.argv[4],K=16,day=864e5,T0=Date.UTC(2027,0,1,12),D=d=>new Date(T0+d*day)
const mkF=async(v,ret)=>{const s=await DefaultScheduler({version:v,desiredRetention:ret,enableShortTerm:false,learningSteps:[],relearningSteps:[],enableFuzz:false,maximumInterval:180});const due=(c,d)=>Math.max(d+1,(c.dueAt-T0)/day)
 return{start:d=>{const c=s.review({card:s.newCard({now:D(d)}),grade:Rating.Good,now:D(d)}).card;return{c,due:due(c,d)}},next:(x,ok,d)=>{x.c=s.review({card:x.c,grade:ok?Rating.Good:Rating.Again,now:D(d)}).card;x.due=due(x.c,d)}}}
const lad=(st,back)=>({start:d=>({i:0,due:d+st[0]}),next:(x,ok,d)=>{x.i=ok?Math.min(st.length-1,x.i+1):back?Math.max(0,x.i-1):0;x.due=d+st[x.i]}})
const base=[5,25,90,180],fam={}
fam['list, miss: start']=[.4,.7,1,2,3].map(k=>lad(base.map(x=>Math.min(180,x*k)),0))
fam['list, miss: back one']=[.4,.7,1,2,3].map(k=>lad(base.map(x=>Math.min(180,x*k)),1))
fam['even gaps']=[10,20,30,60,90,150].map(k=>lad([k],0))
fam['FSRS-6']=await Promise.all([.6,.7,.8,.85,.9].map(r=>mkF('FSRS-6',r)))
fam['FSRS-7']=await Promise.all([.6,.7,.8,.85,.9].map(r=>mkF('FSRS-7',r)))
const at=(pts,q)=>{pts.sort((a,b)=>a[0]-b[0]);if(q<pts[0][0]||q>pts.at(-1)[0])return'  - ';for(let i=1;i<pts.length;i++)if(q<=pts[i][0]){const[a,b]=[pts[i-1],pts[i]];return(100*(a[1]+(b[1]-a[1])*(q-a[0])/(b[0]-a[0]||1))).toFixed(0)+'%'}}
console.log(`\nS0=${S0} spill=${spill}   recall at 10 / 15 / 20 / 30 / 40 questions a week`)
for(const perPart of [false,true])for(const[n,ms]of Object.entries(fam)){const pts=ms.map(m=>{let q=0,r=0;for(let i=1;i<=K;i++){const x=sim(m,{S0,spill,seed:i,cap:99,perPart});q+=x.perWeek/K;r+=x.rec/K}return[q,r]});console.log((perPart?'per Part    ':'per Concept ')+n.padEnd(24),[10,15,20,30,40].map(q=>String(at(pts,q)).padEnd(6)).join(''),' | ',pts.map(p=>`${p[0].toFixed(0)}:${(100*p[1]).toFixed(0)}`).join(' '))}
