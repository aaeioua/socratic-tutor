// PROTOTYPE. With a limit on Concepts per visit: one date per Concept or per Part (then one question per Concept per visit). Args: S0 spill
import {sim} from './schedule.mjs'
const S0=+process.argv[3],spill=+process.argv[4],K=24
const lad=st=>({start:d=>({i:0,due:d+st[0]}),next:(x,ok,d)=>{x.i=ok?Math.min(st.length-1,x.i+1):0;x.due=d+st[x.i]}})
const L={'5/25/90/180':lad([5,25,90,180]),'7/30/90/180':lad([7,30,90,180]),'10/50/180':lad([10,50,180])}
for(const [openP,on] of [[.4,'~3 visits/wk'],[.8,'~6 visits/wk']])for(const N of [40,130])for(const cap of [5,10]){
  const cell=(l,o)=>{let q=0,r=0,m=0;for(let i=1;i<=K;i++){const x=sim(l,{S0,spill,seed:i,cap,N,openP,...o});q+=x.perWeek/K;r+=x.rec/K;m+=x.maxQ/K}return`${(100*r).toFixed(0)}% ${q.toFixed(0)}/wk list ${m.toFixed(0)}`.padEnd(22)}
  console.log(`S0=${S0} spill=${spill} ${on} ${String(N).padStart(3)} Concepts, ${String(cap).padStart(2)} a visit | Concept: ${cell(L['5/25/90/180'],{})}| Part: ${Object.values(L).map(l=>cell(l,{perPart:true,onePer:true})).join('| ')}`)}
