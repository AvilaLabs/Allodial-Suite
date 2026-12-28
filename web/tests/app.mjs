// Opening Drive with the Allodial Key app. A stand-in answers here, the way the app does. With ALLODIAL_KEY=folder, the
// `host` folder of its repository, the real one is asked too, with the test words.
import { live, sleep, textOf, R } from './live.mjs';
import { spawn } from 'node:child_process';
import { createCipheriv, createECDH, createHash, createHmac } from 'node:crypto';
const sha = (...b) => { const h = createHash('sha256'); b.forEach((x) => h.update(x)); return h.digest(); };
const th = (tag, ...b) => sha(sha(tag), sha(tag), ...b);
const everyday = (who, g) => createHmac('sha256', who).update(String(g)).digest();
function answer(who, url, newest) {
  const q = new URL(url).searchParams, to = Buffer.from(q.get('to'), 'hex'), me = createECDH('secp256k1');
  const mine = me.generateKeys(null, 'compressed'), whole = createECDH('secp256k1');
  whole.setPrivateKey(me.getPrivateKey());
  const x = whole.computeSecret(to); // only x, so both signs are tried with the point itself below
  const y = parity(to, me.getPrivateKey());
  const key = th('authority/v0/program-key', sha(Buffer.concat([Buffer.from([2 + y]), x])), to, mine, 'allodial-suite');
  const first = Math.min(+(q.get('from') ?? newest), newest), n = Buffer.alloc(4); n.writeUInt32BE(first);
  const c = createCipheriv('chacha20-poly1305', key, Buffer.alloc(12), { authTagLength: 16 });
  const plain = Buffer.concat([n, ...Array.from({ length: newest - first + 1 }, (_, i) => everyday(who, first + i))]);
  return q.get('return') + '#allodial-key=' + Buffer.concat([mine, c.update(plain), c.final(), c.getAuthTag()]).toString('hex');
}
/** Whether the y of k times a point is odd, which node doesn't tell. */
function parity(point, k) {
  const P = 2n ** 256n - 2n ** 32n - 977n, mod = (a) => ((a % P) + P) % P, pow = (b, e) => { let r = 1n; for (b = mod(b); e; e >>= 1n, b = b * b % P) if (e & 1n) r = r * b % P; return r; };
  const x = BigInt('0x' + point.subarray(1).toString('hex')); let y = pow(x ** 3n + 7n, (P + 1n) / 4n); if (Number(y & 1n) !== point[0] - 2) y = P - y;
  const add = (a, b) => { if (!a) return b; if (!b) return a; if (a[0] === b[0] && a[1] !== b[1]) return null; const m = a[0] === b[0] ? 3n * a[0] ** 2n * pow(2n * a[1], P - 2n) : (b[1] - a[1]) * pow(b[0] - a[0], P - 2n), r = mod(m * m - a[0] - b[0]); return [r, mod(m * (a[0] - r) - a[1])]; };
  let r = null, d = [x, y]; for (let n = BigInt('0x' + k.toString('hex')); n; n >>= 1n, d = add(d, d)) if (n & 1n) r = add(r, d);
  return Number(r[1] & 1n);
}
await live('app', 7416, async (w) => {
  // The page opens the app in a new tab. In these tests that only writes down the address, and the answer is brought by hand.
  const asked = async (p) => { await w.until('the app is asked', () => p.js('!!window.asked')); const u = await p.js('window.asked'); await p.js('window.asked=null'); return u; };
  const bring = async (B, url, seen = async () => false) => {
    const pages = async () => (await B.raw('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page');
    for (const t of await pages()) if (t.url === 'about:blank' && t.attached === false) await B.raw('Target.closeTarget', { targetId: t.targetId });
    const t = await B.window(url), end = Date.now() + 20000;
    // The page closes itself when it has passed the answer on. A spoiled one is only seen in the window that asked.
    const done = async () => !(await pages()).some((p) => p.targetId === t.id) || await Promise.race([t.js('!!window.passed').catch(() => true), sleep(500).then(() => false)]);
    while (!(await done()) && !(await seen()) && Date.now() < end) await sleep(100);
    await t.close().catch(() => {}); await sleep(200);
  };
  const me = 'me', A = await w.browser(), a = await A.window();
  await w.until('it starts with a question', () => a.js(`!!$('dialog.start')`));
  const tabs = async () => (await A.raw('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page').length, before = await tabs();
  await a.click(a.text('Use Allodial Key', 'dialog')); await a.shot('app-waiting'); w.check('in a tab of its own', await tabs() === before + 1);
  let url = await asked(a), u = new URL(url);
  w.check('it asks the app on this computer', u.origin === 'http://127.0.0.1:47110' && u.searchParams.get('return') === 'http://127.0.0.1:7416/' && !u.searchParams.has('from'), url);
  const good = answer(me, url, 0), bad = good.slice(0, -2) + (good.endsWith('00') ? '01' : '00');
  const refused = async () => /can’t be read|can't be read/.test(await a.js(`$('dialog.start').innerText`));
  await bring(A, bad, refused); await w.until('a spoiled answer is refused', refused); await a.shot('app-refused');
  await a.click(a.text('Try again', 'dialog')); url = await asked(a);
  await bring(A, answer(me, url, 0));
  await w.until('the window that asked goes on by itself', () => a.js(`S.ready&&!$('dialog.start')`));
  await a.add([['Mine.txt', 'with my key']]); await a.safe();
  // a computer is stolen: first the app needs a new key
  const B = await w.browser(), b = await B.window(); await w.until('the other asks', () => b.js(`!!$('dialog.start')`)); await b.click(b.text('Use Allodial Key', 'dialog')); await bring(B, answer(me, await asked(b), 0));
  await w.until('the other has it too', async () => (await b.names()).join() === 'Mine.txt'); await b.add([['Two.txt', '2']]); await b.safe();
  await a.js(`go('computers')`); await sleep(500); await a.js(`stolen(S.computers.find(c=>!c.here))`); await sleep(500); await a.click(a.text('Put nothing back', 'dialog')); await a.shot('app-replace');
  await a.click(a.text('I replaced it', 'dialog')); url = await asked(a); w.check('with the one in use, to compare', new URL(url).searchParams.get('from') === '0', url);
  const says = () => a.js(`$('dialog').innerText`);
  await bring(A, answer(me, url, 0)); await w.until('the old key alone doesn’t do', async () => /still has the key from before/.test(await says()));
  await a.click(a.text('Try again', 'dialog')); await bring(A, answer('somebody else', await asked(a), 1)); await w.until('nor does another Allodial Key', async () => /isn.t the one/.test(await says()));
  await a.click(a.text('Try again', 'dialog')); await bring(A, answer(me, await asked(a), 1));
  await w.until('it asks once more', async () => /^Lock out/.test(await says())); await a.click(a.text('Lock it out', 'dialog')); await w.until('it is locked out', () => a.js(`$('dialog h2')?.textContent.endsWith('is locked out')`), 15000); await a.click(a.text('Done', 'dialog'));
  // a new browser gets only the newest key, and has the files from before all the same
  const N = await w.browser(), n = await N.window(); await w.until('a new one asks', () => n.js(`!!$('dialog.start')`)); await n.click(n.text('Use Allodial Key', 'dialog')); await bring(N, answer(me, await asked(n), 1));
  await w.until('it has all files', async () => (await n.names()).join() === 'Mine.txt,Two.txt' && await textOf(n, 'Mine.txt') === 'with my key');
  // an app that is further than Drive was ever used
  const L = await w.browser(), l = await L.window(); await w.until('a later one asks', () => l.js(`!!$('dialog.start')`)); await l.click(l.text('Use Allodial Key', 'dialog')); await bring(L, answer(me, await asked(l), 4));
  await w.until('it asks about earlier keys', async () => /used Drive before/.test(await l.js(`$('dialog.start').innerText`))); await l.shot('app-before');
  await l.click(l.text('Yes, look', 'dialog')); url = await asked(l); w.check('from the first one on', new URL(url).searchParams.get('from') === '0', url); await bring(L, answer(me, url, 4));
  await w.until('the files are there, and the newer key is offered', async () => (await l.names()).length === 2 && await l.js(`$('dialog h2')?.textContent==='There is a new key'`)); await l.shot('app-newer');
  await l.click(l.text('Use the new key', 'dialog')); await w.until('it goes to the newest', () => l.js(`!$('dialog')&&S.generation===4&&!S.over`), 15000); await l.safe();
  const F = await w.browser(), f = await F.window(); await w.until('somebody new asks', () => f.js(`!!$('dialog.start')`)); await f.click(f.text('Use Allodial Key', 'dialog')); await bring(F, answer('new here', await asked(f), 2));
  await f.click(f.text('No, start', 'dialog')); await w.until('it starts with nothing, under the newest key', () => f.js(`S.ready&&!$('dialog.start')&&S.generation===2&&!S.files.size`));
  if (!process.env.ALLODIAL_KEY) return;
  const words = 'abandon '.repeat(11) + 'about', app = spawn('python3', ['-m', 'authority.app', '--software-seed', words, '--port', '47111'], { cwd: process.env.ALLODIAL_KEY, stdio: 'ignore' });
  w.app = 47111;
  try {
    await sleep(1500);
    const D = await w.browser(), d = await D.window(); await d.ready(); await d.add([['Test.txt', 'test words']]); await d.safe();
    const E = await w.browser(), e = await E.window(); await w.until('the last one asks', () => e.js(`!!$('dialog.start')`)); await e.click(e.text('Use Allodial Key', 'dialog'));
    const list = async () => (await E.raw('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page' && t.url.startsWith('http'));
    await w.until('the real app has a tab', async () => (await list()).length === 2);
    const at = (await list()).find((t) => t.url.includes(':47111')), sid = (await E.raw('Target.attachToTarget', { targetId: at.targetId, flatten: true })).result.sessionId;
    const inApp = async (x) => (await E.raw('Runtime.evaluate', { expression: x, returnByValue: true }, sid)).result.result.value;
    await w.until('the real app asks', async () => /Allodial Suite wants you to give it the key/.test(await inApp('document.body?.innerText')));
    await inApp(`document.querySelector('form[action="/approve"] button').click()`);
    await w.until('the tab with the answer closes', async () => (await list()).length === 1);
    await w.until('its key opens the same files as the words', async () => (await e.names()).join() === 'Test.txt', 10000);
  } finally { app.kill(); }
});
