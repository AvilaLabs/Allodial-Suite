// What isn't saved yet is written down on this computer, and comes back after a crash.
import { live, sleep } from './live.mjs';
await live('draft', 7431, async (w) => {
  const F = (n) => `[...S.files.values()].find((f)=>cur(f).name.startsWith('${n}'))`, open = async (p, n) => { await p.js(`view(${F(n)}),1`); await sleep(900); if (await p.js(`!!document.querySelector('dialog.viewer .program')`)) { const [x, y] = await p.pos('dialog.viewer .program'); await p.mouse('mousePressed', x, y); await p.mouse('mouseReleased', x, y); await sleep(200); } }, says = (p) => p.js(`document.querySelector('.saves')?.textContent`);
  const words = (p, n) => p.js(`(async()=>{const f=${F(n)};return f&&cur(f).ver?programOf(f)?programOf(f).text(await bytesOf(f,cur(f))):await (await real.blob(cur(f))).text():''})()`);
  // How many pieces there are, and how much was written.
  const stored = (b) => b.inWorker(`(async()=>{const k=await done(db.transaction('drafts').objectStore('drafts').getAllKeys());return k.length+' '+k.filter((x)=>!x.includes('/')).length})()`), count = (b) => b.inWorker(`(()=>{if(self.wrote===undefined){self.wrote=0;const p=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(b,k){if(this.name==='drafts')self.wrote+=b.length;return p.call(this,b,k)}}const n=self.wrote;self.wrote=0;return n})()`);
  // A long document. It is said to be larger than it is, so that it is saved every 100 seconds, as one with pictures would be.
  let A = await w.browser(), a = await A.window(); await a.ready();
  await count(A); await a.js(`(async()=>{const t='Beginning\\n'+Array.from({length:900},()=>'The hedge is ours. '+Array.from({length:30},()=>Math.random().toString(36).slice(2,8)).join(' ')).join('\\n');const b=await Docs.imports.txt(new TextEncoder().encode(t));putBeside('doc','Large.aldoc',b,null)})()`); await a.safe();
  await open(a, 'Large'); await a.js(`Object.defineProperty(cur(${F('Large')}),'size',{value:5e6,configurable:true}),1`);
  await a.key('Home', 2); await a.type('Apricot '); await w.until('it says that it isn’t saved', async () => (await says(a)) === 'Not saved yet', 3000); await a.shot('draft-owed');
  await w.until('and then that there is a draft', async () => (await says(a)) === 'Draft saved on this computer', 12000); await a.shot('draft-kept');
  const first = await count(A); await a.type('Bramble '); await sleep(4500); await a.type('Cherry '); await sleep(4500); const more = await count(A);
  w.check('later ones only write what is new', more > 0 && more < first * 0.8, [first, more]); console.log('written', first, more);
  w.check('nothing of it is saved in Drive', !(await words(a, 'Large')).includes('Apricot'));
  w.check('what is stored can’t be read', await A.inWorker(`(async()=>{const s=db.transaction('drafts').objectStore('drafts'),all=await done(s.getAll());return !all.some((b)=>/hedge|Large|Apricot/.test(words(b)))})()`));
  // Another window of the same browser leaves it alone.
  const a2 = await A.window(); await a2.ready(); await sleep(1500); w.check('a second window doesn’t take the draft of one that is open', !(await words(a2, 'Large')).includes('Apricot') && !(await a2.js(`document.querySelector('#toasts').textContent.includes('back')`)));
  w.quiet = /./; await A.quit(true); await sleep(300);
  // Meanwhile somebody else writes in it.
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has it without that', async () => (await words(b, 'Large')).includes('hedge') && !(await words(b, 'Large')).includes('Apricot'));
  await open(b, 'Large'); await b.key('End', 2); await b.type(' Walnut'); await b.js(`document.querySelector('dialog.viewer').leave(true)`); await b.safe();
  A = await w.browser(A.prof); a = await A.window(); await a.ready();
  await w.until('after the crash the words are back', async () => { const t = await words(a, 'Large'); return ['Apricot', 'Bramble', 'Cherry'].every((x) => t.includes(x)); }); await a.shot('draft-back');
  await w.until('it says so', () => a.js(`document.querySelector('#toasts').textContent.includes('What you last wrote in Large is back')`), 5000);
  for (const [n, p] of [['here', a], ['there', b]]) await w.until(`and what the other one wrote as well, ${n}`, async () => { const t = await words(p, 'Large'); return ['Apricot', 'Cherry', 'Walnut'].every((x) => t.split(x).length === 2); });
  w.check('it is one file', (await a.names()).join() === 'Large.aldoc' && await a.js(`!${F('Large')}.clash&&!${F('Large')}.apart`), await a.names());
  await a.safe(); await w.until('the draft is gone', async () => (await stored(A)) === '0 0', 5000);
});
