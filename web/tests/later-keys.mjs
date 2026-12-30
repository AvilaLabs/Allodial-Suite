// While Drive is open, nothing that leads to a later key may be in the memory of the engine. Those are the keys that lock a thief out.
import { live, sleep } from './live.mjs';
import { signing, ABOUT, PASS } from './signing.mjs';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
const sha = (...b) => { const h = createHash('sha256'); b.forEach((x) => h.update(x)); return h.digest(); }, th = (tag, ...b) => sha(sha(tag), sha(tag), ...b);
const hmac = (key, ...b) => { const h = createHmac('sha512', key); b.forEach((x) => h.update(x)); return h.digest(); }, N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const four = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }, seed = pbkdf2Sync(ABOUT, 'mnemonic', 2048, 64, 'sha512'), root = hmac('Bitcoin seed', seed);
/** The private key and the chain code at a path, where every step is hardened. */
const at = (...path) => path.reduce((i, step) => {
  const next = hmac(i.subarray(32), Buffer.from([0]), i.subarray(0, 32), four(step | 0x80000000)), sum = (BigInt('0x' + next.subarray(0, 32).toString('hex')) + BigInt('0x' + i.subarray(0, 32).toString('hex'))) % N;
  return Buffer.concat([Buffer.from(sum.toString(16).padStart(64, '0'), 'hex'), next.subarray(32)]);
}, root);
const context = th('authority/v0/context', 'program:allodial-suite'), everyday = (g) => at(75698983, 0, 1, g, ...[0, 4, 8, 12].map((n) => context.readUInt32BE(n)));
/** What Drive encrypts with, by generation, and what that is made from. */
const own = (g) => th('authority/v0/encryption-key-2', th('authority/v0/everyday-hash', everyday(g)));

await live('later-keys', 7469, async (w) => {
  const { window, eyes, is, fill, press, own: typed, opened } = signing(w);
  /** How often each of them is in the memory of the engine. */
  const inMemory = async (B, list) => JSON.parse(await B.inWorker(`(()=>{const m=new Uint8Array(engine.memory.buffer),all=${JSON.stringify(list.map((b) => [...b]))};return JSON.stringify(all.map((x)=>{let n=0;for(let i=m.indexOf(x[0]);i>=0;i=m.indexOf(x[0],i+1)){let k=1;while(k<x.length&&m[i+k]===x[k])k++;if(k===x.length)n++}return n}))})()`));
  /** The key in use has to be there, or the search itself would be broken. */
  const thief = async (B, g, what) => {
    const all = Array.from({ length: 15 - g }, (_, i) => g + 1 + i), n = await inMemory(B, all.map(own)), m = await inMemory(B, all.map((x) => everyday(x).subarray(0, 32)));
    w.check(`${what}: the key in use is found`, (await inMemory(B, [own(g)]))[0] > 0); w.check(`${what}: no later one`, n.every((x) => !x), n); w.check(`${what}: nor what one is made from`, m.every((x) => !x), m);
    const more = await inMemory(B, [Buffer.from(ABOUT), seed, root]); w.check(`${what}: nor the words, the seed or its root`, more.join() === '1,0,0', more); // these words are in the engine itself, for trying it out
  };
  const A = await w.browser(), a = await window(A); await typed(a); await a.add([['Plan.txt', 'x']]); await a.safe(); await thief(A, 0, 'opened with the words');
  await sleep(1500); await a.load(); await eyes(a); await is(a, 'Welcome back'); await fill(a, PASS); await press(a, 'Open'); await w.until('the password opens it', opened(a)); await a.safe(); await thief(A, 0, 'opened with the password');
  for (const g of [1, 2]) {
    await a.js(`(window.went=false,theNextKey(dialog(),null,()=>window.went=true,'words'))`); await a.js(`$('dialog.box').showModal()`);
    await a.js(`(()=>{const f=$('dialog.box textarea');f.value=${JSON.stringify(ABOUT)};f.dispatchEvent(new Event('input'))})()`); await press(a, 'Continue'); await w.until('the new key is there', () => a.js('window.went'));
    await a.js(`($('dialog.box').shut(),real.nextKey(null))`); await w.until('and in use', () => a.js(`S.number===${g}&&!S.over`), 20000); await a.safe(); await thief(A, g, `after lock-out ${g}`);
  }
});
