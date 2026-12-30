// What Drive keeps for sharing, beside the key. The words bring it, the Allodial Key app doesn't yet, and a lock-out changes both or says that it didn't.
import { live, sleep } from './live.mjs';
import { keyapp } from './keyapp.mjs';
import { signing, ABOUT, PASS } from './signing.mjs';
import { createECDH, createHash, createHmac, pbkdf2Sync } from 'node:crypto';
const sha = (...b) => { const h = createHash('sha256'); b.forEach((x) => h.update(x)); return h.digest(); }, th = (tag, ...b) => sha(sha(tag), sha(tag), ...b);
const hmac = (key, ...b) => { const h = createHmac('sha512', key); b.forEach((x) => h.update(x)); return h.digest(); }, N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const four = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }, root = hmac('Bitcoin seed', pbkdf2Sync(ABOUT, 'mnemonic', 2048, 64, 'sha512'));
/** The private key and the chain code at a path, where every step is hardened. */
const at = (...path) => path.reduce((i, step) => {
  const next = hmac(i.subarray(32), Buffer.from([0]), i.subarray(0, 32), four(step | 0x80000000)), sum = (BigInt('0x' + next.subarray(0, 32).toString('hex')) + BigInt('0x' + i.subarray(0, 32).toString('hex'))) % N;
  return Buffer.concat([Buffer.from(sum.toString(16).padStart(64, '0'), 'hex'), next.subarray(32)]);
}, root);
const KEYS = 75698983, FILE = 70737669, context = th('authority/v0/context', 'program:allodial-suite');
/** The key that Drive encrypts with, and the branch that it shares with, by generation. */
const own = (g) => th('authority/v0/encryption-key-2', th('authority/v0/everyday-hash', at(KEYS, 0, 1, g, ...[0, 4, 8, 12].map((n) => context.readUInt32BE(n))))), branch = (g) => at(KEYS, FILE, 1, g);
const watched = (() => { const e = createECDH('secp256k1'); e.setPrivateKey(at(KEYS, FILE, 0).subarray(0, 32)); return e.getPublicKey(null, 'compressed'); })();

await live('sharing', 7468, async (w) => {
  const { give, sure, opened } = keyapp(w), { window, eyes, is, fill, press, own: typed, begin, add, meet, choose, opened: isOpen } = signing(w);
  const S = (p) => p.js(`[S.sharing,S.number].join()`), share = (p, list) => p.js(`real.keys.share(${JSON.stringify(list)}).then(()=>'',(e)=>e.message)`);
  /** How often each of them is in the memory of the engine. */
  const inMemory = async (B, list) => JSON.parse(await B.inWorker(`(()=>{const m=new Uint8Array(engine.memory.buffer),all=${JSON.stringify(list.map((b) => [...b]))};return JSON.stringify(all.map((x)=>{let n=0;for(let i=m.indexOf(x[0]);i>=0;i=m.indexOf(x[0],i+1)){let k=1;while(k<x.length&&m[i+k]===x[k])k++;if(k===x.length)n++}return n}))})()`));
  const has = async (B, g) => (await inMemory(B, [branch(g)]))[0] > 0, later = (g) => [g + 1, g + 2, 9, 15].flatMap((n) => [own(n), branch(n).subarray(0, 32)]);
  const thief = async (B, g, what) => { const n = await inMemory(B, later(g)); w.check(`${what}: no later key can be found in the memory`, n.every((x) => x === 0), n); };
  /** Goes on with the next key, which comes from the app or from the words. */
  const next = async (B, p, g, how) => {
    B.given = { [own]: [[g - 1, own(g - 1)]] }; // the app gave the one in use before
    await p.js(`(window.went=false,theNextKey(dialog(),null,()=>window.went=true${how === 'app' ? `,'app'` : `,'words'`}))`); await p.js(`$('dialog.box').showModal()`);
    if (how === 'app') await give(B, p, 'Continue', own, g); else { await p.js(`(()=>{const f=$('dialog.box textarea');f.value=${JSON.stringify(ABOUT)};f.dispatchEvent(new Event('input'))})()`); await press(p, 'Continue'); }
    await w.until('the new key is there', () => p.js('window.went')); await p.js(`($('dialog.box').shut(),real.nextKey(null))`); await w.until('and in use', () => p.js(`S.number===${g}&&!S.over`), 20000); await sleep(1200);
  };
  const again = async (p) => { await sleep(1500); await p.load(); await eyes(p); await is(p, 'Welcome back'); await fill(p, PASS); await press(p, 'Open'); await w.until('the password opens it', opened(p)); await w.until('and it knows its number', () => p.js('S.number!==undefined')); };

  const A = await w.browser(), a = await window(A); await typed(a); await a.add([['Plan.txt', 'x']]); await a.safe();
  w.check('the words bring it', await S(a) === 'ready,0', await S(a)); w.check('it is the branch that the words lead to', await has(A, 0)); await thief(A, 0, 'opened with the words');
  await again(a); w.check('the password brings it back', await S(a) === 'ready,0' && await has(A, 0), await S(a)); await thief(A, 0, 'opened with the password');
  const kept = await a.js(`(async()=>{let all='';for(const d of await indexedDB.databases()){const db=await new Promise((ok)=>{const r=indexedDB.open(d.name);r.onsuccess=()=>ok(r.result)});for(const s of db.objectStoreNames)for(const v of await new Promise((ok)=>{db.transaction(s).objectStore(s).getAll().onsuccess=(e)=>ok(e.target.result)})){const b=v instanceof Uint8Array?v:v instanceof ArrayBuffer?new Uint8Array(v):v?.bytes||v?.value;if(b)all+=[...new Uint8Array(b.buffer||b)].map((x)=>x.toString(16).padStart(2,'0')).join('')+' '}db.close()}return all})()`);
  w.check('nothing of it can be read in the notes', kept.length > 500 && ![branch(0).subarray(0, 32), branch(0).subarray(32), watched, own(0)].some((x) => kept.includes(x.toString('hex'))), kept.length);
  // A lock-out with the words does both.
  await next(A, a, 1, 'words'); w.check('with the words both are changed', await S(a) === 'ready,1' && await has(A, 1), await S(a)); await thief(A, 1, 'after a lock-out');
  // With the app it is half of it, and that isn't forgotten.
  await next(A, a, 2, 'app'); w.check('with the app the second step is left', await S(a) === 'behind,2' && await has(A, 1) && !(await has(A, 2)), await S(a));
  await again(a); w.check('and it still is after a new start', await S(a) === 'behind,2', await S(a));
  const B = await w.browser(), b = await window(B); await begin(b); await add(a); await meet(b, a); await press(b, 'Yes, the same'); await choose(b); await w.until('another device is added', isOpen(b)); await w.until('it has its number', () => b.js('S.number===2'));
  w.check('it knows that too', await S(b) === 'behind,2', await S(b)); await press(a, 'Done');
  w.check('other words don’t do', (await share(a, 'legal winner thank year wave sausage worth useful legal winner thank yellow')).length > 10 && await S(a) === 'behind,2');
  w.check('the words finish it', await share(a, ABOUT) === '' && await S(a) === 'ready,2' && await has(A, 2), await S(a)); await thief(A, 2, 'after the second step');
  await again(a); w.check('for good', await S(a) === 'ready,2' && await has(A, 2), await S(a));
  w.check('and on the other one by itself', await S(b) === 'behind,2' && await share(b, ABOUT) === '' && await S(b) === 'ready,2' && await has(B, 2), await S(b));
  // A Drive that only knows the app.
  const C = await w.browser(), c = await C.window(); await w.until('a new browser asks', () => c.js(`!!$('dialog.start')`)); await give(C, c, 'Use Allodial Key', own, 2); await sure(c, 'Plan.txt'); await w.until('the app opens it', opened(c)); await w.until('it has its number', () => c.js('S.number===2'));
  w.check('there is nothing for sharing', await S(c) === 'none,2', await S(c)); w.check('until the words are typed once', await share(c, ABOUT) === '' && await S(c) === 'ready,2' && await has(C, 2), await S(c)); await thief(C, 2, 'the app and then the words');
});
