// PROTOTYPE. Signs in, sends a message and watches the reply arrive, under the page policy, at each address given.
import { createRequire } from 'node:module'; import os from 'node:os'
const pc = createRequire(os.homedir() + '/socratic-tutor-materials/stack-trial/tests/')('puppeteer-core'), puppeteer = pc.default ?? pc
const b = await puppeteer.launch({ browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, acceptInsecureCerts: true })
await Promise.all(process.argv.slice(2).map(async base => {
  const p = await b.newPage(), bad = []
  p.on('console', m => { if (/Content-Security-Policy|CSP|blocked/i.test(m.text())) bad.push(m.text().slice(0, 160)) }); p.on('pageerror', e => bad.push('page error ' + String(e).slice(0, 160)))
  const has = t => p.waitForFunction(t => document.querySelector('#state')?.textContent.includes(t), { timeout: 9000 }, t)
  let out = ''
  try {
    await p.goto(base); await has('Signed out'); await p.type('input[name=p]', 'trial'); await p.click('button'); await has('Signed in')
    await p.type('input[name=t]', 'hello'); await p.click('#send')
    const seen = new Set(); const end = Date.now() + 25000
    while (Date.now() < end) { const s = await p.evaluate(() => { const m = document.querySelector('#thread [data-role=tutor]'); return m && [m.dataset.status, m.querySelector('.t').textContent.length] }); if (s) { seen.add(s[1]); if (s[0] === 'done') break } await new Promise(r => setTimeout(r, 60)) }
    const cookie = (await p.cookies()).find(c => c.name === 'session')
    out = `reply arrived in ${seen.size} steps, last ${[...seen].at(-1)} characters; cookie secure: ${cookie?.secure}, readable by scripts: ${await p.evaluate(() => document.cookie.includes('session'))}; clipboard: ${await p.evaluate(() => !!navigator.clipboard)}, secure context: ${await p.evaluate(() => isSecureContext)}`
  } catch (e) { out = 'FAILED ' + String(e).slice(0, 200) }
  console.log(`${base.startsWith('https') ? 'https' : 'http on the home network'}: ${out}\n   policy complaints: ${bad.length ? [...new Set(bad)].join(' | ') : 'none'}`)
}))
await b.close(); process.exit(0)
