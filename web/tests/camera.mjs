// The camera of Scan in a real browser, which films a file and not the room. The page and the worker have the rules of drive/src/page.rs.
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { live, sleep, WEB } from '../contacts/tests/live.mjs';
import { film } from './filmed.mjs';
createRequire(import.meta.url)('../scan.js');
const { Scan } = globalThis, W = 640, H = 480, base = existsSync('/dev/shm') ? '/dev/shm' : tmpdir();

// Two pictures, half a second each, in the plain format that needs no other program. The colors are left grey.
const tmp = process.env.TMPDIR || base; mkdirSync(tmp, { recursive: true });
const dir = mkdtempSync(join(tmp, 'camera-')), tape = join(dir, 'tape.y4m'), says = ['the first code, ' + 'a'.repeat(90), 'the second code, ' + 'b'.repeat(90)];
const frame = (s, turn) => [Buffer.from('FRAME\n'), Buffer.from(film(Scan.make(s), { w: W, h: H, cell: 6, turn, noise: 5, blur: 1 })), Buffer.alloc((W * H) / 2, 128)];
writeFileSync(tape, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F2:1 Ip A1:1 C420\n`), ...frame(says[0], 6), ...frame(says[1], -9)]));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

const rs = readFileSync(join(WEB, '../drive/src/page.rs'), 'utf8'), rule = (n) => new RegExp(`const ${n}: &str =\\s*"([^"]*)"`).exec(rs)[1].replace(/\\\n\s*/g, '');
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>try</title><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="scan.css"><body><div id="app" style="display:block;padding:30px"></div>
<script src="icons.js"></script><script src="art.js"></script><script src="scan.js"></script><script src="scan-camera.js"></script><script src="try.js"></script></body></html>`;
// Notes every stream that the page gets, so that a light that stays on is seen.
const script = `const streams=[],heard=[],failed=[],real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);let slow=0,error=null,asked=[];
navigator.mediaDevices.getUserMedia=async(q)=>{asked.push(JSON.stringify(q));if(slow)await new Promise(r=>setTimeout(r,slow));if(error)throw new DOMException('no',error);const s=await real(/pretend/.test(JSON.stringify(q))?{video:true}:q);streams.push(s);return s};
// With a film of its own the browser has one camera, so a second one is made up.
const list=navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);navigator.mediaDevices.enumerateDevices=async()=>[...await list(),{kind:'videoinput',deviceId:'pretend',label:''}];
const lit=()=>streams.flatMap(s=>s.getTracks()).filter(t=>t.readyState==='live').length,begin=(into=document.querySelector('#app'))=>{window.view=Scan.camera({onread:b=>heard.push(new TextDecoder().decode(b)),onfail:(s,k)=>failed.push([k,s])});into.append(view)};`;

await live('camera', 7460, async (w) => {
  const port = 7460, origin = `http://127.0.0.1:${port}`;
  const allow = (setting) => w.raw('Browser.setPermission', { permission: { name: 'camera' }, setting, origin });
  await allow('granted');
  const p = await w.window('try.html'), { js } = p, workers = [];
  p.on('Target.attachedToTarget', (q) => { if (q.targetInfo.type === 'worker') workers.push(q.sessionId); });
  await p.c('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await js('begin()');
  await w.until('both codes are read', () => js(`heard.includes(${JSON.stringify(says[0])})&&heard.includes(${JSON.stringify(says[1])})`), 15000);
  w.check('each once for each time it comes', await js('heard.every((s,i)=>s!==heard[i-1])'), await js('heard'));
  w.check('only a picture is asked for, never sound', await js(`asked.length===1&&JSON.parse(asked[0]).audio===false&&streams[0].getAudioTracks().length===0`));
  w.check('a laptop asks for the front camera and shows it mirrored', await js(`/"user"/.test(asked[0])&&getComputedStyle(view.querySelector('video')).transform.startsWith('matrix(-1')`));
  // The worker has rules of its own.
  const inWorker = await w.raw('Runtime.evaluate', { expression: `Promise.all([fetch('${origin}/style.css').then(()=>'open',()=>'shut'),Promise.resolve().then(()=>new WebSocket('ws://127.0.0.1:${port}/')).then(s=>new Promise(r=>{s.onopen=()=>r('open');s.onerror=()=>r('shut')}),()=>'shut'),Promise.resolve().then(()=>{importScripts('${origin}/missing.js?'+1);return 'open'}).catch(e=>e.name)])`, awaitPromise: true, returnByValue: true }, workers[0]);
  w.check('the worker can’t connect to anything', ['shut', 'shut'].every((x, i) => inWorker.result?.result?.value?.[i] === x), inWorker); w.errors.length = 0;
  await p.shot('camera-light'); await p.dark(true); await p.shot('camera-dark'); await p.dark(false);
  w.check('two cameras can be switched', await js(`!view.querySelector('.scan-swap').hidden`));
  await p.click('.scan-swap');
  await w.until('the other one runs, and only that', () => js(`streams.length===2&&lit()===1&&/pretend/.test(asked[1])`));
  await js('heard.length=0'); await w.until('and reads', () => js('heard.length>0'));
  w.same('stop() turns the light off at once', await js('view.stop(),lit()'), 0);
  await sleep(300); w.same('and nothing begins again', await js('[lit(),streams.length]'), [0, 2]);
  await js('begin()'); await w.until('a new one', () => js('lit()===1')); w.same('an element that is taken out', await js('view.remove(),lit()'), 0);
  await js(`window.box=document.createElement('dialog');document.body.append(box);begin(box)`); await sleep(300); w.same('in a dialog that isn’t open the camera stays off', await js('lit()'), 0);
  await js('box.showModal()'); await w.until('it begins with the dialog', () => js('lit()===1')); await js('box.close()'); await w.until('and ends with it', () => js('lit()===0'), 1000); await js('box.remove()');
  await js('begin()'); await w.until('one more', () => js('lit()===1'));
  const hide = (s) => js(`Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'${s}'}),document.dispatchEvent(new Event('visibilitychange')),lit()`);
  w.same('a window that is hidden', await hide('hidden'), 0); await hide('visible'); await w.until('it comes back with the window', () => js('lit()===1'));
  await js('view.remove()');
  // Whoever says yes when nobody waits any more
  await js('slow=400,begin(),setTimeout(()=>view.remove(),50),0'); await sleep(900); w.same('a yes that comes too late', await js('[lit(),slow=0]'), [0, 0]);
  for (const [name, kind, like] of [['NotFoundError', 'none', /No camera/], ['NotReadableError', 'busy', /in use/], ['SecurityError', 'unable', /can’t use/]]) { const got = await js(`(async()=>{failed.length=0;error='${name}';begin();await new Promise(r=>setTimeout(r,60));view.remove();error=null;return failed})()`); w.check(`says what is wrong: ${kind}`, got.length === 1 && got[0][0] === kind && like.test(got[0][1]), got); }
  await js(`failed.length=0,Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:undefined}),begin(),0`); await sleep(50); w.same('a browser without cameras', await js('failed.map(f=>f[0])'), ['unable']);
  // A real no
  await allow('denied'); await p.load(); await js('begin()'); await w.until('somebody says no', () => js(`failed.length===1&&failed[0][0]==='refused'&&/isn’t allowed/.test(failed[0][1])`)); w.same('and there is no light', await js('lit()'), 0);
  // A phone
  await allow('granted'); await p.c('Emulation.setTouchEmulationEnabled', { enabled: true }); await p.size(390, 800, true); await p.load(); await js('begin()'); await w.until('a phone reads too', () => js('heard.length>0')); w.check('and asks for the camera at its back', await js('/environment/.test(asked[0])'), await js('asked')); await p.shot('camera-phone');
  const smooth = await js(`new Promise(r=>{const t=[];let l=performance.now();const f=()=>{const n=performance.now();t.push(n-l);l=n;t.length<90?requestAnimationFrame(f):r(t.sort((a,b)=>a-b)[80])};requestAnimationFrame(f)})`); w.say(`while it reads, 9 of 10 pictures of the page come within ${smooth.toFixed(0)} ms`);
  await js('view.stop()');
}, { flags: ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${tape}`], extra: { '/try.html': page, '/try.js': script }, rules: (path) => rule(path === '/scan-reader.js' ? 'SCAN_RULES' : 'PAGE_RULES') });
