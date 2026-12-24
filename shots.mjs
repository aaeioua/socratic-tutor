import {createRequire} from 'module'
const require=createRequire(process.env.HOME+'/socratic-tutor-materials/processing-trial/scripts/')
const p=require('puppeteer-core')
const b=await p.launch({browser:'firefox',executablePath:'/usr/bin/firefox',headless:true})
const S='first new add source start concept edit merge split instr project models spending backup health photo flag update'.split(' ')
const pg=await b.newPage();let errs=[];pg.on('pageerror',e=>errs.push(e.message))
const [vs,mode]=[process.argv[2]||'ABCD',process.argv[3]||'both']
for(const v of vs)for(const [n,w,h] of [['d',1280,800],['p',390,800]]){if(mode!=='both'&&mode!==n)continue
 await pg.setViewport({width:w,height:h});for(const s of S){await pg.goto(`file://${process.cwd()}/index.html?variant=${v}&screen=${s}&frame=1`);await pg.screenshot({path:`shots/${v}-${n}-${s}.png`})
 const o=await pg.evaluate(()=>[...document.querySelectorAll('.scroll,.a-main,.a-panel,.dlg')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className+e.scrollWidth+'>'+e.clientWidth));if(o.length||errs.length)console.log(v,n,s,o,errs);errs=[]}}
// confirmations must fit the window
for(const v of vs)for(const w of [1280,390]){await pg.setViewport({width:w,height:800});await pg.goto(`file://${process.cwd()}/index.html?variant=${v}&screen=source&frame=1`)
 const bad=await pg.evaluate(()=>Object.keys(DLG).filter(k=>{S.dlg=k;render();const e=document.querySelector('.dlg.small-d'),r=e.getBoundingClientRect(),i=e.querySelector('.scroll');return r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight+1||i.scrollWidth>i.clientWidth+1}));console.log(v,w,'dialogs that do not fit:',bad.length?bad:'none',errs.splice(0))}
await b.close()
