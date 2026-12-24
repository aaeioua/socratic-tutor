import {createRequire} from 'module'
const p=createRequire(process.env.HOME+'/socratic-tutor-materials/processing-trial/scripts/')('puppeteer-core')
const b=await p.launch({browser:'firefox',executablePath:'/usr/bin/firefox',headless:true}),pg=await b.newPage(),errs=[];pg.on('pageerror',e=>errs.push(e.message))
const VS=process.argv[2]||'ABCD',BASE=VS.includes('D');const open=async(v,s,w=1280)=>{await pg.setViewport({width:w,height:800});await pg.goto(`file://${process.cwd()}/index.html?variant=${v}&screen=${s}&frame=1`)}
const click=t=>pg.evaluate(t=>{const e=[...document.querySelectorAll('#app button')].filter(x=>x.textContent.trim().startsWith(t)).pop();if(!e)throw Error('no '+t);e.click()},t)
const shot=n=>pg.screenshot({path:`shots/x-${n}.png`}),wait=ms=>new Promise(r=>setTimeout(r,ms))
if(BASE){for(const [w,k] of [[1280,'d'],[390,'p']]){
 await open('D','start',w);await wait(5200);await click('');await pg.evaluate(()=>document.querySelector('#app details summary')?.click());await shot(k+'-started')
 await open('D','source',w);await click('Find every');await shot(k+'-whole');await open('D','source',w);await click('Start, about');await open('D','first',w);await click('Prototype');await shot(k+'-free')
 await open('D','thread',w);await pg.evaluate(()=>{S.view='thread';S.panel='concepts';render()});await shot(k+'-concepts')
 await open('D','add',w);await click('Choose files');await shot(k+'-reading')}
// logic: merge, split, loops, removed Part, undo
await open('D','merge');console.log(await pg.evaluate(()=>{const o=[];const f=(n)=>o.push(n)
 ACT.domerge();f(['merge M+M',st(S.C['10.c1']),S.C['10.c1'].parts.length,S.C['10.c2'].del]);ACT.undo();f(['undo',S.C['10.c1'].parts.length,!!S.C['10.c2'].del])
 S.sel='10.c1';S.f={mo:'10.c3'};f(['merge M+L',st(merged(cur(),S.C['10.c3']))])
 S.f={sp0:true};const was=est(cur());ACT.dosplit();f(['split M',st(S.C['10.c1']),st(S.C['10.c1b']),was]);ACT.undo()
 S.sel='6.c1';addNeed('10.c3');f(['loop, app link dropped',S.loop]);S=fresh();S.sel='6.c1';S.mineLinks=Object.values(S.C).flatMap(c=>c.needs.map(n=>c.id+'>'+n));addNeed('10.c3');f(['loop, all mine',S.loop,S.C['6.c1'].needs])
 S=fresh();S.sel='10.c3';ACT.rmpart({i:2});f(['drop unpassed Part',st(cur()),est(cur())]);S.f.np='x';S.sel='10.c1';ACT.addpart();f(['add Part to M',st(cur())]);return JSON.stringify(o,null,1)}))
}
// random clicks
for(const v of VS)for(const w of [1280,390]){await open(v,'source',w);const r=await pg.evaluate(async()=>{const K=Object.keys(SCREENS);let over=0,seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;for(let i=0;i<900;i++){if(i%45===0){SC=K[(i/45)%K.length];reset();render()}const bs=[...document.querySelectorAll('#app [data-a]')];if(bs.length)bs[Math.floor(rnd()*bs.length)].click();if(document.documentElement.scrollWidth>innerWidth+1)over++;if(i%30===0)await new Promise(r=>setTimeout(r,20))}return over});console.log(v,w,'overflow',r,'errors',errs.splice(0))}
await b.close()
