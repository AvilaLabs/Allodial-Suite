import { live, sleep, F } from './live.mjs';
await live('large', 7407, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  let t = Date.now();
  await a.js(`(async()=>{const p=new Uint8Array(1<<20);const l=[];for(let i=0;i<200;i++){const q=p.slice();new DataView(q.buffer).setUint32(0,i);l.push(q)};await addReal([new File(l,'big.iso')])})()`);
  await sleep(1200); await a.shot('live-large');
  await w.until('200 MB are safe', () => a.js(`/Everything is safe|Saved on this computer/.test($('#foot').textContent)`), 60000); console.log('200 MB up:', Date.now() - t, 'ms');
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('there', () => b.js(`!!${F('big.iso')}`));
  t = Date.now(); w.check('it comes back whole', await b.js(`(async()=>{const f=${F('big.iso')};const x=(await real.open(f,cur(f))).blob;const n=new DataView(await x.slice(199<<20,(199<<20)+4).arrayBuffer()).getUint32(0);return x.size===200<<20&&n===199})()`)); console.log('200 MB down:', Date.now() - t, 'ms');
});
