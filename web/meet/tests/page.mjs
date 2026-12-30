// The page of a meeting in real windows, with the browser's made-up camera and microphone and the real server.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { secp } from './lead.mjs';
const R = fileURLToPath(new URL('../../..', import.meta.url)), Meet = createRequire(import.meta.url)('../line.js'), PORT = +(process.env.PORT || 7698), SHOTS = process.env.SHOTS;
const BROWSER = process.env.BROWSER || ['/usr/bin/brave-browser', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync), PATIENCE = +(process.env.PATIENCE || 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), hex = (b) => Buffer.from(b).toString('hex');
let bad = 0; const check = (what, is, more = '') => { if (!is) bad++; console.log(`${is ? 'ok  ' : 'BAD '} ${what}${is ? '' : ` ${JSON.stringify(more)}`}`); };
const until = async (what, f, ms = 15000) => { const t = Date.now(); let r; while (Date.now() - t < ms * PATIENCE) { try { if ((r = await f())) return check(what, true); } catch (e) { r = e.message; } await sleep(100); } check(what, false, r); };

const lead = secp.secret(), link = Uint8Array.from([0, ...secp.point(lead)]), first = (await Meet.engine(readFileSync(R + 'web/meet/engine.wasm')))(0, link, lead);
const host = spawn((process.env.CARGO_TARGET_DIR || R + 'target') + '/debug/examples/meet', [PORT, 'shut', hex(first.slice(32, 48)), createHash('sha256').update(first.slice(48)).digest('hex')], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, MEET: R + 'web' } });
await new Promise((r) => host.stdout.once('data', r));
const prof = mkdtempSync(tmpdir() + '/meet-'), browser = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--disable-background-networking', '--disable-component-update', '--password-store=basic', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--auto-select-desktop-capture-source=Entire screen', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
try {
  const at = await new Promise((r) => { let s = ''; browser.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) r(m[0]); }); });
  const ws = new WebSocket(at), waits = new Map(), sessions = new Map(); let n = 0; await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waits.get(m.id)(m); waits.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(`${sessions.get(m.sessionId)}: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`); else if (m.method === 'Runtime.consoleAPICalled' && /error|warning/.test(m.params.type)) errors.push(`${sessions.get(m.sessionId)}: ${m.params.args.map((a) => a.value || a.description).join(' ')}`); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${sessions.get(m.sessionId)}: ${m.params.entry.text} ${m.params.entry.url || ''}`); };
  const send = (method, params = {}, sessionId) => new Promise((r, x) => { const id = ++n; waits.set(id, (m) => (m.error ? x(new Error(m.error.message)) : r(m.result))); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const come = async (name, { leads, w = 1200, h = 760, dark = false, phone = false } = {}) => {
    const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, width: w, height: h, newWindow: true }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    sessions.set(sessionId, name); const to = (m, p) => send(m, p, sessionId); for (const d of ['Page', 'Runtime', 'Log']) await to(d + '.enable');
    await to('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: phone }); await to('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    if (leads) await to('Page.addScriptToEvaluateOnNewDocument', { source: `window.leads={lead:Uint8Array.from([${[...lead]}])}` });
    const x = { name, js: async (s) => { const r = await to('Runtime.evaluate', { expression: s, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
      shot: async (as) => { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); const r = await to('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SHOTS}/${as}.png`, Buffer.from(r.data, 'base64')); },
      press: (label) => x.js(`(()=>{const b=[...document.querySelectorAll('button')].find((b)=>!b.closest('[hidden]')&&(b.textContent.trim()===${JSON.stringify(label)}||(b.ariaLabel||'').startsWith(${JSON.stringify(label)})));if(!b)throw new Error('no button '+${JSON.stringify(label)});b.click()})()`), close: () => send('Target.closeTarget', { targetId }), to };
    await to('Page.navigate', { url: `http://localhost:${PORT}/meet/index.html#${Meet.writeLink(link)}` }); await until(`${name} sees the page`, () => x.js(`!!document.querySelector('.before h1')`)); await x.js(`document.querySelector('input').value=${JSON.stringify(name)};document.querySelector('input').dispatchEvent(new Event('input'))`);
    await until(`${name}’s camera`, () => x.js(`!!meeting.media.tracks.camera&&!!meeting.media.tracks.voice`)); return x;
  };
  const people = (x) => x.js(`meeting.s?.people.map((p)=>p.name).sort().join()||''`), shows = (x, name, stream) => x.js(`[...meeting.tiles.values()].some((t)=>t.label.textContent.startsWith(${JSON.stringify(name)})&&t.seen.has(${stream}))`);
  const ann = await come('Ann', { leads: true }), ben = await come('Ben', { dark: true }); await ann.shot('1-before'); await ben.shot('1-before-dark');
  await ann.press('Start'); await until('Ann is in', () => ann.js(`!!document.querySelector('.room')`)); await ann.shot('2-alone');
  await ben.press('Ask to join'); await until('Ann sees that Ben waits', () => ann.js(`/Ben wants to join/.test(document.body.textContent)`)); await ben.shot('2-waiting-dark'); await sleep(400); await ann.shot('3-asks');
  await ann.press('Let in'); await until('both are in', async () => await people(ann) === 'Ben' && await people(ben) === 'Ann');
  await until('they see each other', async () => await shows(ann, 'Ben', 1) && await shows(ben, 'Ann', 1)); await until('and large', async () => await shows(ann, 'Ben', 2) && await shows(ben, 'Ann', 2)); await until('and hear each other', async () => await ann.js(`(meeting.loud||[]).some((l)=>l[1]>0.01)`) && await ben.js(`(meeting.loud||[]).some((l)=>l[1]>0.01)`));
  await sleep(800); await ann.shot('4-two'); await ben.shot('4-two-dark');
  const cat = await come('Cat', { w: 390, h: 780, phone: true }); await cat.shot('1-before-phone'); await cat.press('Ask to join'); await until('Cat waits', () => ann.js(`/Cat wants to join/.test(document.body.textContent)`)); await ann.press('Let in');
  await until('three', async () => await people(ann) === 'Ben,Cat' && await people(cat) === 'Ann,Ben'); await until('all see each other', async () => await shows(cat, 'Ann', 1) && await shows(cat, 'Ben', 1) && await shows(ann, 'Cat', 1) && await shows(ben, 'Cat', 1));
  await sleep(800); await ann.shot('5-three'); await cat.shot('5-three-phone');
  await ann.js(`meeting.media.put({numbers:0})`); await sleep(5000); await ann.js(`meeting.media.put({numbers:0})`); await sleep(300); const numbers = await ann.js(`JSON.stringify(meeting.numbers)`); console.log('     pictures in 5 s, and the longest pause:', numbers);
  check('about as many as are sent', JSON.parse(numbers).filter((l) => l[1] === 1).every((l) => l[2] > 45 / PATIENCE), numbers);
  await ben.press('Raise your hand'); await ben.press('Chat'); await ben.js(`(()=>{const i=document.querySelector('.side input');i.value='Shall we begin?';i.form.requestSubmit()})()`); await until('a hand and a message', () => ann.js(`!!document.querySelector('.hand')&&/Shall we begin/.test(document.querySelector('.says').textContent)`)); await ann.press('People'); await sleep(400); await ann.shot('6-people'); await ben.shot('6-chat-dark');
  await cat.press('Turn the microphone off'); await cat.press('Turn the camera off'); await until('Cat’s camera is off', () => ann.js(`meeting.s.people.some((p)=>p.name==='Cat'&&!p.cam&&!p.mic)&&!meeting.tiles.get('p'+meeting.s.people.find((p)=>p.name==='Cat').seat).eyes.size`));
  await ben.js(`meeting.media.madeScreen=()=>{const c=document.createElement('canvas');c.width=1600;c.height=900;const p=c.getContext('2d');let n=0;setInterval(()=>{p.fillStyle='#fff';p.fillRect(0,0,1600,900);p.fillStyle='#222';p.font='44px Inter';for(let i=0;i<14;i++)p.fillText('Line '+(i+1)+' of a page that Ben shows to the others, '+(n+i),80,90+i*60);n++},200);return c.captureStream(10)}`);
  await ben.press('Share your screen'); await until('they see the screen', async () => await shows(ann, 'Ben’s screen', 3) && await shows(cat, 'Ben’s screen', 3)); await sleep(1500); await ann.press('People'); await sleep(500); await ann.shot('7-screen'); await cat.shot('7-screen-phone');
  await ben.press('Stop sharing'); await until('and no more', () => ann.js(`![...meeting.tiles.keys()].some((k)=>k[0]==='s')`));
  await ann.press('People'); await ann.js(`meeting.media.call('sendAway',meeting.s.people.find((p)=>p.name==='Cat').seat)`); await until('Cat is taken out', () => cat.js(`/taken out/.test(document.body.textContent)`)); await cat.shot('8-out-phone');
  await ann.press('Leave'); await sleep(200); await ann.shot('9-ending'); await ann.press('End meeting for everyone'); await until('it is over for Ben', () => ben.js(`/taken out|over/.test(document.body.textContent)`)); await until('and for Ann', () => ann.js(`/You left/.test(document.body.textContent)`)); await ann.shot('9-left');
} catch (e) { bad++; console.log('STOPPED', e.stack); }
check('no errors', !errors.length, errors.slice(0, 8));
browser.kill(); host.kill(); await sleep(500); rmSync(prof, { recursive: true, force: true });
console.log(`${bad} bad`); process.exit(bad ? 1 : 0);
