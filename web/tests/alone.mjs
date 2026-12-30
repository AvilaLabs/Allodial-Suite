// A small file needs no draft, and a new file that never reached the host is only in one.
import { live, sleep } from './live.mjs';
await live('alone', 7433, async (w) => {
  const F = (n) => `[...S.files.values()].find((f)=>cur(f).name.startsWith('${n}'))`, open = async (p, n) => { await p.js(`view(${F(n)}),1`); await sleep(900); if (await p.js(`!!document.querySelector('dialog.viewer .program')`)) { const [x, y] = await p.pos('dialog.viewer .program'); await p.mouse('mousePressed', x, y); await p.mouse('mouseReleased', x, y); await sleep(200); } }, says = (p) => p.js(`document.querySelector('.saves')?.textContent`);
  const words = (p, n) => p.js(`(async()=>{const f=${F(n)};return f&&cur(f).ver?programOf(f)?programOf(f).text(await bytesOf(f,cur(f))):await (await real.blob(cur(f))).text():''})()`);
  // How many pieces there are, and how much was written.
  const stored = (b) => b.inWorker(`(async()=>{const k=await done(db.transaction('drafts').objectStore('drafts').getAllKeys());return k.length+' '+k.filter((x)=>!x.includes('/')).length})()`), count = (b) => b.inWorker(`(()=>{if(self.wrote===undefined){self.wrote=0;const p=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(b,k){if(this.name==='drafts')self.wrote+=b.length;return p.call(this,b,k)}}const n=self.wrote;self.wrote=0;return n})()`);
  let A = await w.browser(), a = await A.window(); await a.ready(); const B = await w.browser(), b = await B.window(); await b.ready();
  // A small file is saved so soon that no draft is needed.
  await a.js(`(putBeside('note','Small.alnotes',Notes.blank(),null),putBeside('doc','Little.aldoc',Docs.blank(),null),1)`); await a.safe(); await count(A); await open(a, 'Little');
  for (let i = 0; i < 8; i++) { await a.type(`word${i} `); await sleep(1000); }
  const small = await count(A); await w.until('a small file is saved', async () => (await says(a)) === 'Saved', 8000); console.log('written for a small one', small); w.check('and it needed no draft', small === 0, small);
  // The host refuses. A new file is only in the draft then.
  await a.js(`document.querySelector('dialog.viewer').leave(true)`); await A.inWorker(`(post=async()=>{throw new Error('cut')},1)`); await a.js(`(async()=>{const f=add('text','Alone.txt',words2body(''),0);render();view(f)})()`); await sleep(600); await a.type('Only here'); await w.until('without a connection there is a draft', async () => (await says(a)) === 'Draft saved on this computer', 14000);
  await sleep(3500); w.quiet = /./; await A.quit(true); await sleep(300); A = await w.browser(A.prof); a = await A.window(); await a.ready(); await w.until('a file that never arrived is there', async () => (await words(a, 'Alone')) === 'Only here'); await a.safe(); await w.until('on the other computer too', async () => (await words(b, 'Alone')) === 'Only here');
  await a.load(); await a.ready(); await sleep(1500); w.check('and it doesn’t come twice', (await a.names()).filter((n) => n.startsWith('Alone')).length === 1 && (await stored(A)) === '0 0', [await a.names(), await stored(A)]);
});
