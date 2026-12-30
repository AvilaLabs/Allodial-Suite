// What the tests need that open Drive with the Allodial Key app. A stand-in answers here, the way the app does.
import { sleep } from './live.mjs';
import { createCipheriv, createECDH, createHash, createHmac } from 'node:crypto';
const sha = (...b) => { const h = createHash('sha256'); b.forEach((x) => h.update(x)); return h.digest(); };
const th = (tag, ...b) => sha(sha(tag), sha(tag), ...b);
export const NAME = 'program:allodial-suite';
/** `who` is a name, or gives the keys itself. */
export const everyday = (who, g) => typeof who === 'function' ? who(g) : createHmac('sha256', who).update(String(g)).digest();
/** What the app would send back. `more` are other keys with the newest number, from before a seed was added. `given` is what it gave
 *  before, which it always gives again and adds to. */
export function answer(who, url, newest, more = [], given = []) {
  const q = new URL(url).searchParams, to = Buffer.from(q.get('to'), 'hex'), me = createECDH('secp256k1');
  const mine = me.generateKeys(null, 'compressed'), whole = createECDH('secp256k1');
  whole.setPrivateKey(me.getPrivateKey());
  const x = whole.computeSecret(to), y = parity(to, me.getPrivateKey()); // node only gives x
  const key = th('authority/v0/key-answer', sha(Buffer.concat([Buffer.from([2 + y]), x])), to, mine, NAME);
  const pair = (g, k) => { const n = Buffer.alloc(4); n.writeUInt32BE(g); return Buffer.concat([n, k]); };
  const earlier = q.get('earlier')?.split(',').map(Number) || [];
  const c = createCipheriv('chacha20-poly1305', key, Buffer.alloc(12), { authTagLength: 16 });
  const all = [[newest, everyday(who, newest)], ...more.map((k) => [newest, k]), ...earlier.filter((g) => g !== newest).map((g) => [g, everyday(who, g)])];
  for (const x of given) if (!all.some((y) => y[1].equals(x[1]))) all.push(x);
  given.splice(0, given.length, ...all);
  const plain = Buffer.concat([all[0], ...all.slice(1).sort((a, b) => b[0] - a[0])].map((x) => pair(...x)));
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

export function keyapp(w) {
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
  const earlier = (url) => new URL(url).searchParams.get('earlier');
  const says = (p) => p.js(`[...document.querySelectorAll('dialog')].map(d=>d.innerText).join()`);
  /** Presses what is there, and answers what the app is asked then. */
  /** Each browser is on a computer of its own, with an app that has given other keys. */
  const reply = (B, who, url, newest, more) => bring(B, answer(who, url, newest, more, ((B.given ??= {})[who] ??= [])));
  /** At the first start the app is one step further in. */
  const toApp = async (p) => { if (!(await p.js(`[...document.querySelectorAll('dialog.start .way strong')].some((e)=>e.textContent.startsWith('I’ve used'))`))) return p.click(p.text('Use Allodial Key', 'dialog')); await p.click(p.text('I’ve used', 'dialog')); await p.click(p.text('In the Allodial Key app', 'dialog')); };
  const give = async (B, p, button, who, newest, more) => { button === 'Use Allodial Key' ? await toApp(p) : await p.click(p.text(button, 'dialog')); const url = await asked(p); await reply(B, who, url, newest, more); return url; };
  /** The first key of a browser is asked about. `files` is a name that has to be there, or nothing if there are none. */
  const sure = async (p, files) => { await w.until(files ? 'it asks if these files are mine' : 'it asks whose key that is', async () => { const s = await says(p); return files ? /Are these your files/.test(s) && s.includes(files) : /Did your own Allodial Key answer/.test(s); }); await p.click(p.text('Yes', 'dialog')); };
  const start = async (who, newest, more) => { const B = await w.browser(), p = await B.window(); await w.until('a new browser asks', () => p.js(`!!$('dialog.start')`)); return [B, p, await give(B, p, 'Use Allodial Key', who, newest, more)]; };
  const opened = (p) => () => p.js(`S.ready&&!$('dialog.start')`);
  return { toApp, asked, bring, reply, earlier, says, give, sure, start, opened };
}
