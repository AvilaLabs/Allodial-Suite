// Whatever stops somebody who is adding a device, nothing of it is left: not in the notes, not in the page, and not in the memory of the worker.
import { live, sleep } from './live.mjs';
import { signing } from './signing.mjs';
import { createHash } from 'node:crypto';
const sha = (...b) => { const h = createHash('sha256'); for (const x of b) h.update(x); return h.digest(); };
await live('device-gone', 7467, async (w) => {
  const { eyes, window, title, is, press, letters, shown, see, choose, opened, own, begin, add, meet, notes } = signing(w);
  /** Writes down what the source of the worker gives, and everything that the worker says to its windows. */
  const spy = (B) => B.inWorker(`(()=>{self.drawn=[];self.told=[];const g=crypto.getRandomValues.bind(crypto);crypto.getRandomValues=(b)=>{g(b);if(b.length===32)self.drawn.push([...b]);return b};
    const o=MessagePort.prototype.postMessage;MessagePort.prototype.postMessage=function(m,...r){self.told.push(m);return o.call(this,m,...r)};return 1})()`);
  /** The secret half of the last key pair, and the two draws that it was made of. */
  const secrets = async (B) => { const d = JSON.parse(await B.inWorker('JSON.stringify(self.drawn)')).slice(-2).map((b) => Buffer.from(b)), tag = sha('allodial-suite/v0/device-secret'); return [sha(tag, tag, ...d), ...d]; };
  const forget = (B) => B.inWorker('(self.drawn=[],1)');
  /** How often each of them is in the memory of the engine. */
  const inMemory = async (B, list) => JSON.parse(await B.inWorker(`(()=>{const m=new Uint8Array(engine.memory.buffer),all=${JSON.stringify(list.map((b) => [...b]))};return JSON.stringify(all.map((x)=>{let n=0;for(let i=m.indexOf(x[0]);i>=0;i=m.indexOf(x[0],i+1)){let k=1;while(k<x.length&&m[i+k]===x[k])k++;if(k===x.length)n++}return n}))})()`));
  /** All that the page was told since then, with bytes as hex. */
  const told = (B) => B.inWorker(`JSON.stringify(self.told,(k,v)=>v instanceof Uint8Array?[...v].map((x)=>x.toString(16).padStart(2,'0')).join(''):v)`);
  const step = (p, s, v = []) => p.js(`real.keys.device('${s}',Uint8Array.from(${JSON.stringify([...v])})).then(()=>'',(e)=>e.message)`);
  const gone = async (p, what) => { for (const s of ['read', 'yes', 'use', 'look', 'give']) w.check(`${what}, and there is no ${s}`, /Start again/.test(await step(p, s))); };

  const A = await w.browser(), a = await window(A); await own(a); await a.add([['Plan.txt', 'x']]); await a.safe(); await spy(A);
  const key = Buffer.from(JSON.parse(await A.inWorker(`words(call('roots'))`)).slice(-64), 'hex');
  const B = await w.browser(), b = await window(B); await is(b, 'Your files, and only yours'); await spy(B); const second = await window(B); // so that the worker stays when one window goes
  // back from the first code
  await begin(b); const s1 = await secrets(B); w.check('the secret is in the memory of the worker while it is needed', (await inMemory(B, s1.slice(0, 1)))[0] > 0);
  await press(b, 'Back'); await is(b, 'Where is your key?'); await sleep(300); w.check('and gone after going back', (await inMemory(B, s1)).join() === '0,0,0', await inMemory(B, s1)); await gone(b, 'it went back');
  // back when the second code was read, and with the window
  for (const [how, leave] of [['no', async () => press(b, 'No')], ['back from the password', async () => { await press(b, 'Yes, the same'); await is(b, 'Choose a password'); await press(b, 'Back'); }], ['the window closed', () => b.c('Page.navigate', { url: 'about:blank' })]]) {
    if (/Nothing was opened/.test(await title(b))) await press(b, 'Back');
    await forget(A); await begin(b); const t = await secrets(B); await add(a); await meet(b, a); const e = await secrets(A);
    w.check(`${how}: the key came, and what opened it is gone`, (await inMemory(B, [key]))[0] > 0 && (await inMemory(B, t)).join() === '0,0,0', [await inMemory(B, [key]), await inMemory(B, t)]);
    w.check(`${how}: the old one forgot its half at once`, (await inMemory(A, e)).join() === '0,0,0', await inMemory(A, e));
    const page = await told(B); w.check(`${how}: the page never heard of the key or a secret`, page.length > 100 && ![key, ...t].some((x) => page.includes(x.toString('hex'))));
    await leave(); await sleep(500); w.check(`${how}: the key is gone too`, (await inMemory(B, [key]))[0] === 0, await inMemory(B, [key]));
    w.check(`${how}: and nothing is written`, await notes(second) === 0); await press(a, 'Done');
  }
  const heard = await told(A); w.check('nor did the page of the open one', ![key, ...await secrets(A)].some((x) => heard.includes(x.toString('hex'))));
  await b.load(); await eyes(b); await is(b, 'Your files, and only yours'); await gone(b, 'the window came back');
  // Two windows. The later one counts.
  await begin(b); const first = await shown(b); await begin(second); w.check('each window has a code of its own', (await shown(second)).join() !== first.join()); await gone(b, 'another window began');
  // The old one closes its box in the middle.
  for (const [how, close] of [['Escape', () => a.key('Escape')], ['Cancel', () => press(a, 'Cancel')]]) { await add(a); if (how === 'Escape') { await see(a, await shown(second)); await is(a, 'Do both show the same letters?'); } await close(); await w.until(`${how} closes it`, () => a.js(`!$('dialog')`)); w.check('the camera is let go', await a.js('window.codeEye===null')); await gone(a, `closed with ${how}`); }
  // time. Three minutes are two seconds here
  const quick = `{const o=globalThis.setTimeout;globalThis.setTimeout=(f,ms,...r)=>o(f,ms===180000?2000:ms,...r)}1`;
  await a.js(quick); await second.js(quick); await A.inWorker(quick); await B.inWorker(quick);
  await press(second, 'Back'); await begin(second); const late = await secrets(B); await add(a, null); await w.until('it asks', () => a.js(`!!$('dialog.device-box .secret')`));
  await is(second, 'That took too long'); await is(a, 'That took too long'); await sleep(300); await second.shot('device-late-new'); await a.shot('device-late-old'); w.check('and it is forgotten', (await inMemory(B, late)).join() === '0,0,0'); await gone(second, 'late'); await gone(a, 'late'); await press(a, 'Close');
  await second.js(`document.documentElement.innerHTML.includes(${JSON.stringify(Buffer.from(first).toString('hex'))})`);
  // The engine looks at the clock itself, so it doesn't depend on a timer that a sleeping laptop holds back.
  await B.inWorker(`(globalThis.setTimeout=()=>0,1)`); await press(second, 'Back'); await second.js(`(globalThis.setTimeout=()=>0,1)`); await begin(second); await B.inWorker(`(()=>{const n=Date.now;Date.now=()=>n()+181e3;return 1})()`); await gone(second, 'a clock that went on');
});
