// The slide show of Photos with real encrypted files: videos that come in pieces, an album from two computers, and no host for a while.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { live, sleep } from './live.mjs';
const media = (n) => readFileSync(new URL(`../photos/tests/media/${n}`, import.meta.url));
await live('show', 7452, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  const src = `${w.dir}/src`; mkdirSync(src);
  const made = await a.js(`(async()=>{const out=[];for(let i=0;i<5;i++){const b=new Uint8Array(await (await Photos.drawn(photo(i),i,Date.UTC(2024+i%3,4,3+i,9))).arrayBuffer());let s='';for(let k=0;k<b.length;k+=9000)s+=String.fromCharCode(...b.subarray(k,k+9000));out.push(btoa(s))}return out})()`), paths = made.map((b, i) => { const f = `${src}/IMG_${i}.jpg`; writeFileSync(f, Buffer.from(b, 'base64')); return f; });
  // A short film with 40 MB of nothing behind it, so that it takes as long as a real one to arrive.
  const film = media('film-sound.mp4'), pad = Buffer.alloc(40e6); pad.writeUInt32BE(pad.length); pad.write('free', 4, 'latin1'); for (let i = 8; i < pad.length; i += 4096) pad.writeUInt32LE(i * 2654435761 % 2 ** 32, i); writeFileSync(`${src}/party.mp4`, Buffer.concat([film, pad])); writeFileSync(`${src}/moves.gif`, media('moves.gif')); paths.push(`${src}/party.mp4`, `${src}/moves.gif`);
  const show = `document.querySelector('dialog.viewer .alps')`, open = async (p) => { await p.click('[data-own=photos]'); await w.until('Photos opens', () => p.js(`!!document.querySelector('dialog.viewer .alp')`)); await sleep(500); };
  // Photos keeps its things to itself, so the test takes hold of the show as it begins.
  const hold = (p) => p.js(`(()=>{const o=Photos.show.Show.prototype.open;Photos.show.Show.prototype.open=function(){globalThis.now_=this;return o.call(this)};return 1})()`);
  const tiles = (p) => p.js(`+(document.querySelector('dialog.viewer .alp-title small')?.textContent||0)`);
  await open(a); await hold(a); const { root } = await a.c('DOM.getDocument'), { nodeId } = await a.c('DOM.querySelector', { nodeId: root.nodeId, selector: 'dialog.viewer .alp > input[type=file]:not([webkitdirectory])' }); await a.c('DOM.setFileInputFiles', { nodeId, files: paths }); await w.until('seven come in', () => a.js(`!!document.querySelector('.alp-report')`), 60000); await a.key('Enter'); await sleep(300); w.check('and are there', await tiles(a) === 7, await tiles(a));
  await a.js(`document.querySelector('dialog.viewer').leave(true)`); await a.safe(90000);

  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has them', () => b.js(`[...S.files.values()].filter((f)=>/\\.(jpg|mp4|gif)$/.test(cur(f).name)).length===7`)); await open(b); await hold(b); await w.until('and shows them', async () => (await tiles(b)) === 7);
  // From here on 4 MB arrive in a second, so the video needs ten of them.
  await B.raw('Network.enable', {}, B.worker); const slow = await B.raw('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 4e6, uploadThroughput: 4e6 }, B.worker); w.check('a slower connection', !slow.error, slow);
  await b.js(`(()=>{globalThis.seen_=[];const o=Photos.show.Show.prototype.show;Photos.show.Show.prototype.show=function(s,l){seen_.push([Math.round(performance.now()),cur(S.files.get(s.ids[0])).name,Math.round(Math.max(0,this.now()-this.due))]);return o.call(this,s,l)};return 1})()`);
  await b.click('dialog.viewer [aria-label="Slide show"]'); await w.until('it plays', () => b.js('now_.begun'), 20000); await b.js(`now_.change({...now_.set,secs:2,order:'mixed'})`);
  const got = new Set(); for (let i = 0; i < 200 && got.size < 7; i++) { for (const n of await b.js(`(now_.layers.at(-1)?.ids||[]).map((id)=>cur(S.files.get(id)).name)`)) got.add(n); await sleep(200); } w.check('every one has its turn, with the video and the GIF', got.size === 7, [...got]);
  const seen = await b.js('seen_'), at = seen.findIndex((x) => x[1] === 'party.mp4'); w.check('pictures came before the video, which wasn’t there yet', at >= 3, seen); w.check('and nothing kept anybody waiting', seen.slice(1).every((x) => x[2] < 1500), seen); console.log(`     the video of 40 MB came ${((seen[at][0] - seen[0][0]) / 1000).toFixed(1)} s after the start, as number ${at + 1}`);
  console.log('     ' + await b.js(`(()=>{const r=now_.plan.rate;return 'files arrive with '+(r.mean/1000).toFixed(1)+' MB a second, taken as '+(r.speed()/1000).toFixed(1)+', after '+r.n+' measurements'})()`)); await b.shot('show-real');
  // A browser that has no whole screen for a page, as on an iPhone. It fills the window.
  await b.key('Escape'); await w.until('it ends', () => b.js(`!${show}`)); await b.js(`(()=>{Element.prototype.requestFullscreen=()=>Promise.reject(new TypeError('Not here.'));return 1})()`); await sleep(500);
  await b.click('dialog.viewer [aria-label="Slide show"]'); await w.until('it plays again', () => b.js(`!!${show}&&now_.begun`)); await b.js(`now_.change({...now_.set,secs:2})`); await sleep(1500);
  w.check('without the whole screen it fills the window', await b.js(`(()=>{const r=${show}.getBoundingClientRect(),at=(x,y)=>!!document.elementFromPoint(x,y)?.closest('.alps');return !document.fullscreenElement&&[r.left,r.top,r.right,r.bottom].map(Math.round).join()===[0,0,innerWidth,innerHeight].join()&&at(5,5)&&at(innerWidth-5,innerHeight-5)})()`), await b.js(`(()=>{const r=${show}?.getBoundingClientRect();return [r&&[r.left,r.top,r.right,r.bottom],innerWidth,innerHeight]})()`)); await b.shot('show-window');
  // The host goes away.
  await w.stop(); const n = await b.js('now_.plan.turns'); await sleep(9000); w.check('it goes on without a connection', await b.js('now_.plan.turns') >= n + 3, [n, await b.js('now_.plan.turns')]);
  await b.key('Escape'); await w.until('it ends as well', () => b.js(`!${show}`)); w.check('and Photos is still open', await b.js(`!!document.querySelector('dialog.viewer .alp')`)); w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/ERR_CONNECTION|Failed to (?:load|fetch)/.test(e)));
});
