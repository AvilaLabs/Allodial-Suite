// What the tests need that add a device. What one page shows is painted in front of the camera of the other by the test.
import { sleep } from './live.mjs';
export const ABOUT = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
export const PASS = 'four quiet hedgehogs';

export function signing(w) {
  /** A window that can never open a real camera. What it gets instead is a picture that the test paints: a code on something gray, a bit turned,
   *  with a little noise. The page draws, films and reads with the real `Scan`. */
  const eyes = async (p, there = true) => { while (!(await p.js(`document.readyState==='complete'`))) await sleep(50); await p.js(`(()=>{
    const c=document.createElement('canvas');c.width=1280;c.height=720;const x=c.getContext('2d');window.filmed={streams:[],code:null,refuse:null};
    setInterval(()=>{x.fillStyle='#777';x.fillRect(0,0,1280,720);if(filmed.code){x.save();x.translate(640,360);x.rotate(.12);x.drawImage(filmed.code,-240,-240,480,480);x.restore()}x.fillStyle='rgba(0,0,0,'+Math.random()/20+')';x.fillRect(0,0,1280,720)},60);
    window.painted=(svg)=>new Promise((ok,no)=>{const s=svg.cloneNode(true),i=new Image();s.setAttribute('xmlns','http://www.w3.org/2000/svg');s.setAttribute('width',600);s.setAttribute('height',600);i.onload=()=>ok(i);i.onerror=()=>no(new Error('no picture'));i.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(s))});
    window.readFrom=(i,w=i.width,h=i.height,turn=0)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#777';x.fillRect(0,0,w,h);x.translate(w/2,h/2);x.rotate(turn);x.drawImage(i,-w/2,-h/2,w,h);const b=Scan.read(Scan.gray(x.getImageData(0,0,w,h).data),w,h);return b&&[...b]};
    navigator.mediaDevices.enumerateDevices=async()=>${there ? "[{kind:'videoinput',deviceId:'a'}]" : '[]'};
    navigator.mediaDevices.getUserMedia=async(q)=>{if(filmed.refuse)throw new DOMException('no',filmed.refuse);if(q.audio)throw new Error('sound was asked for');const s=c.captureStream(15);filmed.streams.push(s);return s}})()`); };
  /** How many cameras are on. */
  const lit = (p) => p.js(`filmed.streams.flatMap(s=>s.getTracks()).filter(t=>t.readyState==='live').length`);
  const window_ = async (B, there) => { const p = await B.window(); await eyes(p, there); return p; };
  const title = (p) => p.js(`(document.querySelector('dialog.device-box')||document.querySelector('dialog.box')||document.querySelector('dialog.start'))?.querySelector('h1,h2')?.textContent`);
  const is = (p, t, ms) => w.until(`“${t}”`, async () => await title(p) === t, ms);
  const press = (p, t) => p.click(p.text(t, 'dialog'), { wait: 250 });
  const hint = (p) => p.js(`[...document.querySelectorAll('dialog .hint')].at(-1)?.textContent`);
  const letters = (p) => p.js(`document.querySelector('dialog .device-letters')?.textContent`);
  /** What the code on the screen says, read from the picture of it. */
  const shown = (p) => p.js(`(async()=>{const s=document.querySelector('dialog .device-code svg');return s?readFrom(await painted(s)):null})()`);
  /** Holds a code in front of a camera. */
  const see = (p, bytes) => p.js(`(async()=>{const c=await painted(Scan.write(Uint8Array.from(${JSON.stringify([...bytes])})));filmed.code=c;return !!document.querySelector('dialog scan-camera')})()`);
  const says = async (p, bytes, re) => { w.check('the camera looks', await see(p, bytes)); return w.until(`it says ${re}`, async () => re.test(await hint(p)), 8000); };
  const fill = (p, t, n = 0) => p.js(`(()=>{const f=document.querySelectorAll('dialog .secret')[${n}];f.value=${JSON.stringify(t)};f.dispatchEvent(new Event('input'))})()`);
  const choose = async (p, t = PASS) => { await is(p, 'Choose a password'); await fill(p, t); await fill(p, t, 1); await press(p, 'Continue'); };
  const opened = (p) => () => p.js(`S.ready&&!document.querySelector('dialog.start')`);
  /** Opens Drive with the test words as if they were somebody's own, and a password. */
  const own = async (p, pass = PASS) => {
    await is(p, 'Private file storage'); await press(p, 'I’ve used'); await press(p, 'On paper');
    await p.js(`(()=>{const f=$('dialog textarea');f.value=${JSON.stringify(ABOUT)};f.dispatchEvent(new Event('input'))})()`); await press(p, 'Continue');
    await choose(p, pass); await w.until('it is open, or says that nothing is there', async () => await opened(p)() || await title(p) === 'Your Allodial Key opens this too'); if (!(await opened(p)())) await press(p, 'Open Drive'); await w.until('it is open', opened(p));
  };
  /** The new one, up to its first code. */
  const begin = async (p) => { await w.until('the start is there', () => title(p)); if (await title(p) === 'Private file storage') await press(p, 'I’ve used'); await is(p, 'Where is your key?'); await press(p, 'In Drive on another device'); await is(p, 'Show this to your other device'); return shown(p); };
  /** The open one, up to its camera. */
  const add = async (p, pass = PASS) => { await p.js(`go('computers')`); await sleep(300); await p.click(p.text('Add a device', '#page'), { wait: 250 }); if (pass) { await w.until('it asks for the password', () => p.js(`!!$('dialog.device-box .secret')`)); await fill(p, pass); await press(p, 'Continue'); await is(p, 'Scan the code on the new device'); } };
  /** Everything from the first code to the letters of the second one on the new device. */
  const meet = async (fresh, old) => {
    await see(old, await shown(fresh)); await is(old, 'Do both devices show the same letters?');
    const one = [await letters(fresh), await letters(old)]; await press(old, 'Yes, the same'); await is(old, 'Show this to the new device');
    await press(fresh, 'Read its code'); await is(fresh, 'Scan the code on the other device'); await see(fresh, await shown(old)); await is(fresh, 'Do both devices show the same letters?');
    const two = [await letters(fresh), await letters(old)];
    w.check('the letters are the same on both, each time', one[0] === one[1] && two[0] === two[1] && one[0] !== two[0] && /^[02-9ac-hj-np-z]{8}$/.test(one[0]) && /^[02-9ac-hj-np-z]{8}$/.test(two[0]), [one, two]);
  };
  const notes = (p) => p.js(`(async()=>{let n=0;for(const d of await indexedDB.databases()){const db=await new Promise((ok,no)=>{const r=indexedDB.open(d.name);r.onsuccess=()=>ok(r.result);r.onerror=no});for(const s of db.objectStoreNames)n+=await new Promise((ok)=>{db.transaction(s).objectStore(s).count().onsuccess=(e)=>ok(e.target.result)});db.close()}return n})()`);
  return { lit, eyes, window: window_, title, is, press, hint, letters, shown, see, says, fill, choose, opened, own, begin, add, meet, notes };
}
