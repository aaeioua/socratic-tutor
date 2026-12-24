// PROTOTYPE. Same cases, but nothing is reviewed sooner than a day, FSRS-7 against FSRS-6.
import {DefaultScheduler,Rating} from 'ts-fsrs'
const day=864e5,t0=new Date('2027-01-01T12:00:00Z'),{Again:A,Good:G,Easy:E}=Rating
const mk=(version,cap=180)=>DefaultScheduler({version,desiredRetention:.9,enableShortTerm:false,learningSteps:[],relearningSteps:[],enableFuzz:false,maximumInterval:cap})
for(const v of ['FSRS-7','FSRS-6']){const s=await mk(v);console.log(v)
 for(const [n,rs,late=1] of [['all pass',[G,G,G,G,G]],['miss at 1st review',[G,A,G,G,G,G]],['miss at 2nd review',[G,G,A,G,G,G,G]],['miss at 4th review',[G,G,G,G,A,G,G,G]],['two misses running',[G,G,G,A,A,G,G,G,G]],['"I know this", then pass',[E,G,G]],['"I know this", then miss',[E,A,G,G,G,G]],['pass at 4.8d only after 60d',[G,G,G],12]]){
  let c=s.newCard({now:t0}),t=t0,o=[];for(const r of rs){c=s.review({card:c,grade:r,now:t}).card;const iv=Math.max(1,(c.dueAt-t)/day);o.push(iv.toFixed(1));t=new Date(+t+iv*late*day)}console.log('  '+n.padEnd(30),o.join('  '))}}
