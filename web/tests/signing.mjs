// What the tests need that add a device. The camera here is a stand-in: what one page shows is carried to the other by the test.
import { sleep } from './live.mjs';
export const ABOUT = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
export const PASS = 'four quiet hedgehogs';

export function signing(w) {
  /** A window that can never open a real camera. */
  const eyes = async (p, there = true) => { while (!(await p.js(`document.readyState==='complete'`))) await sleep(50); await p.js(`(()=>{
    navigator.mediaDevices.getUserMedia=()=>Promise.reject(new Error('not in a test'));
    navigator.mediaDevices.enumerateDevices=async()=>${there ? "[{kind:'videoinput'}]" : '[]'};
    window.codeShown=null;window.codeEye=null;
    const draw=window.codeDraw??=globalThis.Scan||Contacts.qr;
    globalThis.Scan={make:draw.make,path:draw.path,read:draw.read,gray:draw.gray,
      camera({onread,onfail}){const e=document.createElement('div');e.style.background='linear-gradient(135deg,#8a8f98,#474b52)';window.codeEye=onread;window.codeBlind=onfail;e.stop=()=>{if(window.codeEye===onread)window.codeEye=null};return e},
      write(b){window.codeShown=[...b];if(draw.write)return draw.write(b);const g=draw.make(b),n=g.length+8,e=document.createElement('div');e.innerHTML='<svg viewBox="0 0 '+n+' '+n+'" shape-rendering="crispEdges"><path d="'+draw.path(g)+'"/></svg>';return e},
    }})()`); };
  const window_ = async (B, there) => { const p = await B.window(); await eyes(p, there); return p; };
  const title = (p) => p.js(`(document.querySelector('dialog.device-box')||document.querySelector('dialog.box')||document.querySelector('dialog.start'))?.querySelector('h1,h2')?.textContent`);
  const is = (p, t, ms) => w.until(`“${t}”`, async () => await title(p) === t, ms);
  const press = (p, t) => p.click(p.text(t, 'dialog'), { wait: 250 });
  const hint = (p) => p.js(`[...document.querySelectorAll('dialog .hint')].at(-1)?.textContent`);
  const letters = (p) => p.js(`document.querySelector('dialog .device-letters')?.textContent`);
  const shown = (p) => p.js('window.codeShown');
  /** Holds a code in front of a camera. */
  const see = (p, bytes) => p.js(`window.codeEye?(window.codeEye(Uint8Array.from(${JSON.stringify([...bytes])})),true):false`);
  const says = async (p, bytes, re) => { w.check('the camera looks', await see(p, bytes)); return w.until(`it says ${re}`, async () => re.test(await hint(p)), 8000); };
  const fill = (p, t, n = 0) => p.js(`(()=>{const f=document.querySelectorAll('dialog .secret')[${n}];f.value=${JSON.stringify(t)};f.dispatchEvent(new Event('input'))})()`);
  const choose = async (p, t = PASS) => { await is(p, 'Choose a password'); await fill(p, t); await fill(p, t, 1); await press(p, 'Continue'); };
  const opened = (p) => () => p.js(`S.ready&&!document.querySelector('dialog.start')`);
  /** Opens Drive with the test words as if they were somebody's own, and a password. */
  const own = async (p, pass = PASS) => {
    await is(p, 'Your files, and only yours'); await press(p, 'I have an'); await press(p, 'On paper');
    await p.js(`(()=>{const f=$('dialog textarea');f.value=${JSON.stringify(ABOUT)};f.dispatchEvent(new Event('input'))})()`); await press(p, 'Continue');
    await choose(p, pass); await w.until('it is open', opened(p));
  };
  /** The new one, up to its first code. */
  const begin = async (p) => { await w.until('the start is there', () => title(p)); if (await title(p) === 'Your files, and only yours') await press(p, 'I have an'); await is(p, 'Where is your key?'); await press(p, 'Sign in with another device'); await is(p, 'Show this to your other device'); return shown(p); };
  /** The open one, up to its camera. */
  const add = async (p, pass = PASS) => { await p.js(`go('computers')`); await sleep(300); await p.click(p.text('Add a device', '#page'), { wait: 250 }); if (pass) { await w.until('it asks for the password', () => p.js(`!!$('dialog.device-box .secret')`)); await fill(p, pass); await press(p, 'Continue'); await is(p, 'Read the code on the new device'); } };
  /** Everything from the first code to the letters of the second one on the new device. */
  const meet = async (fresh, old) => {
    await see(old, await shown(fresh)); await is(old, 'Do both show the same letters?');
    const one = [await letters(fresh), await letters(old)]; await press(old, 'Yes, the same'); await is(old, 'Show this to the new device');
    await press(fresh, 'Read its code'); await is(fresh, 'Read the code on the other one'); await see(fresh, await shown(old)); await is(fresh, 'Do both show the same letters?');
    const two = [await letters(fresh), await letters(old)];
    w.check('the letters are the same on both, each time', one[0] === one[1] && two[0] === two[1] && one[0] !== two[0] && /^[02-9ac-hj-np-z]{8}$/.test(one[0]) && /^[02-9ac-hj-np-z]{8}$/.test(two[0]), [one, two]);
  };
  const notes = (p) => p.js(`(async()=>{let n=0;for(const d of await indexedDB.databases()){const db=await new Promise((ok,no)=>{const r=indexedDB.open(d.name);r.onsuccess=()=>ok(r.result);r.onerror=no});for(const s of db.objectStoreNames)n+=await new Promise((ok)=>{db.transaction(s).objectStore(s).count().onsuccess=(e)=>ok(e.target.result)});db.close()}return n})()`);
  return { eyes, window: window_, title, is, press, hint, letters, shown, see, says, fill, choose, opened, own, begin, add, meet, notes };
}
