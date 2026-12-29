// Bringing pictures in goes on while the window is hidden, and only making their small pictures waits until somebody comes back.
import { mkdirSync, writeFileSync } from 'node:fs';
import { live, sleep } from './live.mjs';
await live('hidden', 7440, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  const stored = (t, n) => t.js(`[...S.files.values()].filter((f)=>f.type==='image'&&cur(f).name.startsWith('${n}')&&!cur(f).gone&&cur(f).ver&&f.sync.state==='safe').length`), away = () => a.js('document.hidden');
  const cover = async () => { const { result: { targetId } } = await A.raw('Target.createTarget', { url: 'about:blank' }); await A.raw('Target.activateTarget', { targetId }); return targetId; };
  const src = `${w.dir}/src`; mkdirSync(src);
  // Each with a day of its own, and all of them different.
  const made = await a.js(`(async()=>{const out=[];for(let i=0;i<60;i++){const c=new OffscreenCanvas(1600,1200),x=c.getContext('2d');for(let k=0;k<300;k++){x.fillStyle='hsl('+(i*37+k*11)%360+' 60% 50%)';x.fillRect((k*97+i*13)%1600,(k*61)%1200,160,120)}const b=new Uint8Array(await (await c.convertToBlob({type:'image/jpeg'})).arrayBuffer());let s='';for(let k=0;k<b.length;k+=9000)s+=String.fromCharCode(...b.subarray(k,k+9000));out.push(btoa(s))}return out})()`);
  const paths = made.map((b, i) => { const f = `${src}/IMG_2024${String(1 + (i % 12)).padStart(2, '0')}${String(1 + (i % 28)).padStart(2, '0')}_1200${String(i).padStart(2, '0')}.jpg`; writeFileSync(f, Buffer.from(b, 'base64')); return f; });
  await a.js(`(()=>{const o=Photos.open;Photos.open=(...x)=>(window.pics=o(...x));return 1})()`); await a.program('photos'); await w.until('Photos opens', () => a.js(`!!document.querySelector('dialog.viewer .alp')`)); await sleep(500);

  await a.js(`(async()=>{const l=[];for(let i=0;i<120;i++){const c=new OffscreenCanvas(320,240),x=c.getContext('2d');x.fillStyle='hsl('+i*3+' 60% 50%)';x.fillRect(0,0,320,240);x.fillRect(i,i,9,9);l.push(new File([await c.convertToBlob({type:'image/jpeg'})],'late_'+i+'.jpg'))}window.late=l;return 1})()`);
  const { root } = await a.c('DOM.getDocument'), { nodeId } = await a.c('DOM.querySelector', { nodeId: root.nodeId, selector: 'dialog.viewer .alp > input[type=file]:not([webkitdirectory])' });
  await a.c('DOM.setFileInputFiles', { nodeId, files: paths }); const over = await cover(), at = await stored(a, 'IMG_');
  w.check('the window is hidden while they come in', (await away()) && at < 60, at);
  await w.until('all of them come in and are stored', async () => (await stored(a, 'IMG_')) === 60, 60000); w.check('and it was hidden all the time', await away());
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('another computer has them all', async () => (await stored(b, 'IMG_')) === 60, 60000); await B.quit();

  // What gets into Drive by another way is stored as well. Photos looks at it once somebody comes back.
  await a.js(`(addReal(late),1)`);
  await w.until('they are stored too', async () => (await stored(a, 'late_')) === 120, 60000); await sleep(1500); w.check('still hidden', await away());
  const learned = () => a.js(`window.learned?.length??-1`);
  await a.js(`(async()=>{const L=(await pics.ready,pics.app.lib);window.learned=[];const was=L.learn.bind(L);L.learn=(it)=>{learned.push([it.id,L.soon.has(it.id)]);return was(it)};return 1})()`);
  w.check('nothing was made small meanwhile', (await a.js(`pics.app.lib.left`)) >= 100, await a.js(`pics.app.lib.left`));
  await A.raw('Target.closeTarget', { targetId: over }); await A.raw('Target.activateTarget', { targetId: a.id });
  await w.until('it goes on when somebody comes back', async () => !(await away()) && (await learned()) >= 100, 60000);
  const first = await a.js(`learned.map((x)=>x[1])`), n = first.filter(Boolean).length; w.check('with those in sight first', n > 0 && first.slice(0, n).every(Boolean), [n, first.slice(0, 40)]);
});
