// Photos on two computers with a real host behind them, with real files made in the page.
import { mkdirSync, writeFileSync } from 'node:fs';
import { live, sleep } from './live.mjs';
await live('photos', 7432, async (w) => {
  const tiles = (p) => p.js(`+(document.querySelector('dialog.viewer .alp-title small')?.textContent||0)`),
    // Only what is in view is drawn. All of that has to have its picture.
    shown = async (p) => ((await p.js(`(()=>{const l=[...document.querySelectorAll('dialog.viewer .alp-tile')];return l.length>1&&l.every((t)=>t.classList.contains('there'))})()`)) ? tiles(p) : 0), shut = (p) => p.js(`document.querySelector('dialog.viewer').leave(true)`);
  const pics = (p) => p.js(`[...S.files.values()].filter((f)=>f.type==='image'&&!cur(f).gone).length`), of = (e) => `[...S.files.values()].filter((f)=>cur(f).name.endsWith('${e}')&&!cur(f).gone&&!f.side)`, count = (p, e) => p.js(`${of(e)}.length`);
  const A = await w.browser(), a = await A.window(); await a.ready();
  // Six pictures with dates of their own, as files on the disk.
  const src = `${w.dir}/src`; mkdirSync(src);
  const made = await a.js(`(async()=>{const out=[];for(let i=0;i<6;i++){const b=new Uint8Array(await (await Photos.drawn(photo(i),i,Date.UTC(2024+i%3,4,3+i,9))).arrayBuffer());let s='';for(let k=0;k<b.length;k+=9000)s+=String.fromCharCode(...b.subarray(k,k+9000));out.push(btoa(s))}return out})()`);
  const paths = made.map((b, i) => { const f = `${src}/IMG_${i}.jpg`; writeFileSync(f, Buffer.from(b, 'base64')); return f; });
  const pick = async (p, files) => { const { root } = await p.c('DOM.getDocument'), { nodeId } = await p.c('DOM.querySelector', { nodeId: root.nodeId, selector: 'dialog.viewer .alp > input[type=file]:not([webkitdirectory])' }); await p.c('DOM.setFileInputFiles', { nodeId, files }); await w.until('the report comes', () => p.js(`!!document.querySelector('.alp-report')`)); const s = await p.js(`document.querySelector('.alp-report').innerText`); await p.click(p.text('Done')); await sleep(300); return s; };

  await a.program('photos'); await w.until('Photos opens', () => a.js(`!!document.querySelector('dialog.viewer .alp')`)); await sleep(500); await a.shot('photos-empty');
  w.check('six come in', /^6 |\b6 pictures/.test(await pick(a, paths))); await w.until('and are shown', async () => (await shown(a)) === 6, 30000); await a.shot('photos-six');
  const again = await pick(a, paths); w.check('the same ones don’t come in twice', /already/i.test(again) && (await pics(a)) === 6, again);
  // A favourite, and a picture that is turned.
  const first = await a.js(`document.querySelector('.alp-tile').dataset.id`), was = await a.js(`cur(S.files.get('${first}')).body.hash`);
  await a.click(`(document.querySelector('.alp-tile[data-id="${first}"]'))`); await sleep(1000); w.check('the picture fills the window', await a.js(`(()=>{const r=document.querySelector('.alp-shot img').getBoundingClientRect(),s=document.querySelector('.alp-stage').getBoundingClientRect();return s.height>400&&r.height>300})()`)); await a.key('f'); await sleep(300); await a.key('r'); await sleep(1500); await a.shot('photos-one'); await a.key('Escape'); await sleep(400);
  await w.until('turning it is a new version of the same file', () => a.js(`(()=>{const f=S.files.get('${first}');return f.v.length===2&&!!cur(f).ver&&cur(f).body.hash!=='${was}'})()`)); await w.until('what was learned is kept', async () => (await count(a, '.alfacts')) === 1 && (await count(a, '.alpreview')) >= 1, 60000);
  await sleep(1500); await shut(a); await a.safe();

  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has all of it', async () => (await pics(b)) === 6 && (await count(b, '.alfacts')) === 1);
  const asked = await b.js(`(window.opened=[],window.blob0=real.blob,real.blob=(v,p)=>{opened.push(v.name);return blob0(v,p)},1)`); w.check('watching', asked === 1);
  await b.program('photos'); await w.until('it shows them', async () => (await shown(b)) === 6, 30000); await b.shot('photos-other');
  w.check('it didn’t make a second one', (await count(b, '.alphotos')) === 1); w.check('and it didn’t have to fetch every picture for that', (await b.js(`opened.filter((n)=>n.endsWith('.jpg')).length`)) <= 1, await b.js(`opened`));
  w.check('the favorite is one here too', await b.js(`(async()=>{const f=${of('.alphotos')}[0];return new TextDecoder().decode(await bytesOf(f,cur(f))).includes('${first}')})()`));
  // Both open. One deletes, the other brings another one in.
  await a.program('photos'); await w.until('open on both', async () => (await shown(a)) === 6);
  const gone = await a.js(`[...document.querySelectorAll('.alp-tile')].find(e=>e.dataset.id!=='${first}').dataset.id`); await b.click(`(document.querySelector('.alp-tile[data-id="${gone}"]'))`); await sleep(1000); await b.key('Delete'); await sleep(500); await b.key('Escape');
  await w.until('deleted on the other as well', async () => (await tiles(a)) === 5 && (await tiles(b)) === 5); w.check('it is in Deleted', await a.js(`cur(S.files.get('${gone}')).gone`));
  // Back to the picture from before.
  await a.js(`(()=>{const d=Photos.drive(${of('.alphotos')}[0]);return d.back('${first}','${was}'.slice(0,16)).then(()=>1)})()`); await w.until('the original is back on both', async () => (await b.js(`cur(S.files.get('${first}')).body.hash`)) === was && (await a.js(`cur(S.files.get('${first}')).body.hash`)) === was);
  // The same for one that was deleted in the meantime. It comes back.
  await a.js(`(()=>{const d=Photos.drive(${of('.alphotos')}[0]);return d.back('${gone}',d.versions('${gone}')[0].is).then(()=>1)})()`); await w.until('a deleted one comes back too', async () => !(await b.js(`cur(S.files.get('${gone}')).gone`)) && !(await a.js(`cur(S.files.get('${gone}')).gone`)));
  // Both write down what they learned, and what the other one wrote comes in while one is still reading or saving. Nothing that was written is lost again.
  await shut(a); await shut(b); for (const p of [a, b]) { await p.js(`(()=>{const L=Photos.Library;Photos.Library=class extends L{constructor(...x){super(...x);window.lib=this;const had=this.drive.has;this.drive.has=(id)=>/^learned/.test(id)||had(id)}};window.quick=real.blob;real.blob=async(v,p)=>{const x=await quick(v,p);if(v.name?.endsWith('.alfacts')&&window.slow){window.reads=true;await new Promise((r)=>setTimeout(r,slow));reads=false}return x}})()`); await p.program('photos'); await w.until('open again', async () => (await shown(p)) === 6, 30000); }
  // One has written, the other one begins to read that and to write what it learned itself, and a second one comes in while it still reads.
  const learn = (p, name, ms) => p.js(`(async()=>{const l=lib,one=[...l.facts.facts.values()][0],newest=()=>l.drive.own.list('alfacts')[0].n;slow=${ms};if(slow)while(newest()===l.index.n)await new Promise((r)=>setTimeout(r,5));l.facts.facts.set('${name}',{...one,id:'${name}'});l.changedFacts=true;await l.flush();return 1})()`);
  for (let n = 0; n < 4; n++) { const [p, q] = n % 2 ? [a, b] : [b, a]; for (const t of [a, b]) await w.until('the newest is read', () => t.js(`!lib.flushing&&lib.drive.own.list('alfacts')[0].n===lib.index.n`), 20000); const slow = learn(q, `learned${n}c`, 4000); await learn(p, `learned${n}a`, 0); await w.until('it is being read', () => q.js('!!window.reads'), 20000); await learn(p, `learned${n}b`, 0); await slow; await a.safe(); await b.safe(); }
  await w.until('there are no other versions left', () => a.js(`[...S.files.values()].every((f)=>!f.side||cur(f).gone)`), 30000); await a.safe();
  const lost = await a.js(`(async()=>{const f=${of('.alfacts')}[0],seen=new Map(),out=[];for(const v of f.v){if(!v.ver)continue;const x=new Set(Photos.facts.read(new Uint8Array(await(await quick(v)).arrayBuffer())).facts.keys());seen.set(v.ver,x)}const last=seen.get(cur(f).ver);for(let i=0;i<4;i++)for(const n of ['a','b','c'])if(!last.has('learned'+i+n))out.push(i+n);return out})()`); w.check('what one of them learned is still there after the other one wrote', !lost.length, lost);
  await shut(a); await shut(b); await a.safe(); await b.safe(); w.check('no copies because of two computers', (await count(a, '.alphotos')) === 1 && (await count(b, '.alfacts')) === 1, [await a.names(), await b.names()]);
});
