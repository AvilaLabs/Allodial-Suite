import { live, F } from './live.mjs';
await live('many', 7406, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  let t = Date.now();
  await a.js(`(async()=>{await addReal(Array.from({length:1500},(_,i)=>new File(['this is text number '+i],'n'+String(i).padStart(4,'0')+'.txt')))})()`);
  console.log('shown after', Date.now() - t); await a.until; 
  await w.until('1500 files are safe', () => a.js(`/Everything is safe|Saved on this computer/.test($('#foot').textContent)`), 90000);
  console.log('safe after', Date.now() - t);
  // A computer that stops for a moment just then doesn't make the page wait for minutes afterwards.
  await A.inWorker(`(()=>{const f=call;call=(what,...a)=>{if(what==='view'){call=f;self.held=performance.now();while(performance.now()-held<8000);}return f(what,...a)};return 1})()`);
  t = Date.now(); await a.add([['held.txt', 'held up']]);
  await w.until('the worker was held up', () => A.inWorker('!!self.held'), 15000);
  await w.until('a file is safe soon after the worker was held up', () => a.js(`${F('held.txt')}?.sync.state==='safe'`), 20000); console.log('after being held up for 8 s:', Date.now() - t);
  const lag = await a.js(`new Promise(r=>{let m=0,l=performance.now(),n=0;const f=()=>{const t=performance.now();m=Math.max(m,t-l);l=t;++n<180?requestAnimationFrame(f):r(m)};change([[${F('n0003.txt')},{name:'a renamed.txt'}]],'renamed');render();requestAnimationFrame(f)})`);
  console.log('longest frame while renaming', Math.round(lag), 'ms');
  const B = await w.browser(); t = Date.now(); const b = await B.window(); await b.ready();
  await w.until('another browser has them all', () => b.js(`S.files.size>=1500`), 30000); console.log('there after', Date.now() - t);
});
