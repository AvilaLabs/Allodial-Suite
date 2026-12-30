// The reader of QR codes: codes of every size, codes that another program wrote, pictures of a camera that isn't there (filmed.mjs) with every kind
// of damage, and rubbish. It prints how many are read for each kind of damage and how long a picture takes.
//   COMPARE=1 node web/tests/scan.mjs    lets OpenCV read the same pictures, if Python has it
//   MANY=40 node web/tests/scan.mjs      takes more pictures of each kind, and FUZZ=60 throws rubbish at it for so many seconds
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { film, take, random, squeeze, KINDS } from './filmed.mjs';
createRequire(import.meta.url)('../scan.js');
const { Scan } = globalThis, P = Scan.parts, same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]), MANY = +(process.env.MANY || 12), text = (b) => b && new TextDecoder().decode(b);
// How many of a hundred have to be read, where it isn't nearly all of them.
const LEAST = { 'blurred, 0.6 of a cell': 0, 'glare in two spots': 75, 'blurred, half a cell': 75 };

const PY = { // two readers of OpenCV, of which one that reads is enough, and its writer
  read: `
import sys,numpy as np,cv2
b=sys.stdin.buffer; all=[cv2.QRCodeDetector()]+([cv2.QRCodeDetectorAruco()] if hasattr(cv2,'QRCodeDetectorAruco') else [])
while True:
    h=b.read(8)
    if len(h)<8: break
    w,hh=[int(x) for x in np.frombuffer(h,np.uint32)]; a=np.frombuffer(b.read(w*hh),np.uint8).reshape(hh,w); t=b''
    for d in all:
        try: t=t or d.detectAndDecodeBytes(a)[0]
        except Exception: pass
    print(t.hex())`,
  write: `
import cv2,random,json,numpy as np
E=cv2.QRCodeEncoder; random.seed(5); out=[]; A='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'
for i in range(64):
    kind=['NUMERIC','ALPHANUMERIC','BYTE','AUTO'][i//4%4]; p=E.Params(); p.correction_level=i%4; p.mode=getattr(cv2,'QRCodeEncoder_MODE_'+kind)
    t=''.join(random.choice('0123456789' if kind=='NUMERIC' else A if kind=='ALPHANUMERIC' else 'abc XYZ 123,é') for _ in range([1,2,3,8,41,150,300][i//4%7]))
    b=(E.create(p).encode(t)<128).astype(int); y,x=np.where(b); out.append([kind,t,b[y.min():y.max()+1,x.min():x.max()+1].tolist()])
print(json.dumps(out))`,
};
const python = (code, input) => { const r = spawnSync('python3', ['-c', code], { input, maxBuffer: 1e9 }); return r.status === 0 ? String(r.stdout) : null; };

const JOBS = {
  kind(name) {
    const missed = [], pics = []; let read = 0, wrong = 0;
    for (let i = 0; i < MANY; i++) { const p = take(Scan, name, i), r = P.find(p.gray, p.w, p.h); if (same(r, p.bytes)) read++; else { missed.push(`${p.version}${p.level}`); if (r) wrong++; } if (process.env.COMPARE) pics.push(p); }
    const other = pics.length && python(PY.read, Buffer.concat(pics.flatMap((p) => [Buffer.from(new Uint32Array([p.w, p.h]).buffer), Buffer.from(p.gray)])));
    return { read, wrong, missed, other: other ? other.split('\n').filter((l, i) => pics[i] && l === Buffer.from(pics[i].bytes).toString('hex')).length : null };
  },
  /** Every version, level and mask that is read, small and sharp, each with random bytes. */
  all() {
    const r = random(3), bad = []; let n = 0;
    for (let v = 1; v <= 25; v++) for (const [k, level] of ['L', 'M', 'Q', 'H'].entries()) {
      const most = P.holds(v, level) - (v < 10 ? 2 : 3), bytes = Uint8Array.from({ length: (v + k) % 3 ? most : r.int(0, most) }, () => r.int(0, 255)), code = Scan.make(bytes, { version: v, level, mask: (v + k * 3) % 8 }), c = 3 + (v % 3), size = (code.length + 8) * c, g = new Uint8Array(size * size).fill(225);
      code.forEach((row, y) => row.forEach((on, x) => { if (on) for (let j = 0; j < c; j++) g.fill(30, ((y + 4) * c + j) * size + (x + 4) * c, ((y + 4) * c + j) * size + (x + 5) * c); }));
      n++; if (!same(P.find(g, size, size), bytes)) bad.push(`${v}${level}`);
    }
    return { n, bad };
  },
  other() {
    const list = JSON.parse(python(PY.write) || 'null'); if (!list) return null;
    const bad = []; for (const [kind, t, code] of list) if (text(P.find(film(code, { cell: Math.min(7, 640 / (code.length + 8)), turn: 4, tilt: 12 }), 1280, 720)) !== t) bad.push([kind, t.slice(0, 20), t.length]);
    return { n: list.length, bad };
  },
  /** Errors that are thrown into a block: up to half as many as it has bytes for them, or as many if it is known where. */
  mend() {
    const r = random(9), bad = []; let n = 0, fooled = 0;
    for (let i = 0; i < 4000; i++) {
      const extra = [7, 10, 13, 18, 22, 26, 30][i % 7], data = Uint8Array.from({ length: r.int(9, 120) }, () => r.int(0, 255)), good = Uint8Array.from([...data, ...P.correcting(data, extra)]), block = good.slice(), places = [...good.keys()].sort(() => r() - 0.5);
      const lost = r.int(0, extra), hidden = (extra - lost) >> 1, sick = places.slice(0, lost + hidden); for (const p of sick) block[p] ^= r.int(0, 255);
      const got = P.mend(block, extra, places.slice(0, lost)); n++; if (got < 0 || !same(block, good)) bad.push([extra, lost, hidden]);
      const far = good.slice(); for (const p of places.slice(0, extra)) far[p] ^= r.int(1, 255); if (P.mend(far, extra, []) >= 0 && extra > 20) fooled++;
    }
    return { n, bad, fooled };
  },
  /** Rubbish, and pictures that were good before something happened to them. Nothing may be thrown, take long, or be read as something else. */
  rubbish(_, ms, seed) {
    const r = random(seed), t0 = performance.now(), bad = []; let n = 0, slowest = 0, read = 0, p = null;
    while (performance.now() - t0 < ms) {
      let w = r.int(1, 420), h = r.int(1, 420), g, want = null; const how = r.int(0, 9);
      if (how < 4) {
        if (!p || r() < 0.1) { const s = Uint8Array.from({ length: r.int(0, 220) }, () => r.int(0, 255)); p = { s, w: 420, h: 380, g: film(Scan.make(s, { level: 'LMQH'[r.int(0, 3)] }), { w: 420, h: 380, cell: r.in(2.5, 6), turn: r.in(0, 360), tilt: r.in(-30, 30), seed: r.int(0, 1e6), swap: r() < 0.3 }) }; }
        ({ w, h } = p); g = p.g.slice(); want = p.s;
        for (let k = r.int(0, 8); k > 0; k--) { const x = r.int(0, w - 1), y = r.int(0, h - 1), a = r.int(1, 90), b = r.int(1, 60), l = r.int(-1, 255), dx = r.int(-20, 20); for (let j = y; j < Math.min(h, y + b); j++) for (let i = x; i < Math.min(w, x + a); i++) g[j * w + i] = l < 0 ? r() * 256 : l < 60 ? g[j * w + Math.max(0, i - Math.abs(dx))] : l; }
        if (how === 3) g = squeeze(g, w, h, r.int(1, 20));
      } else {
        g = new Uint8Array(w * h); const c = r.int(1, 9), a = r.int(0, 255), b = r.int(0, 255), q = r.int(2, 9), salt = r.int(1, 1e6);
        for (let i = 0; i < g.length; i++) { const x = ((i % w) / c) | 0, y = ((i / w / c) | 0); g[i] = how === 4 ? r() * 256 : how === 5 ? a : how === 6 ? ((x % 7 === 0 || x % 7 === 6 || y % 7 === 0 || y % 7 === 6 || (x % 7 > 1 && x % 7 < 5 && y % 7 > 1 && y % 7 < 5)) ? a : b) : how === 7 ? (Math.imul(x * 7919 + y * 104729 + salt, 2654435761) >>> 30 ? a : b) : how === 8 ? (Math.max(Math.abs((i % w) - w / 2), Math.abs(i / w - h / 2)) / c) % q < q / 2 ? a : b : (x * q + y * a) & 255; }
      }
      const t = performance.now(); let got = null;
      try { got = P.find(g, w, h); } catch (e) { bad.push([how, w, h, e.stack.slice(0, 300)]); }
      slowest = Math.max(slowest, performance.now() - t); n++; if (got) { read++; if (!same(got, want)) bad.push(['read as something else', how, w, h, got.length]); }
    }
    return { n, bad: bad.slice(0, 5), slowest, read };
  },
};
if (!isMainThread) parentPort.on('message', ([job, ...more]) => parentPort.postMessage(JOBS[job](...more)));
else {
  const out = [], t0 = performance.now(); let wrong = 0;
  const check = (what, ok, more = '') => { if (!ok) wrong++; out.push(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(more)?.slice(0, 700)}`); };
  const fuzz = +(process.env.FUZZ || 6) * 1000, jobs = [['all'], ['other'], ['mend'], ['rubbish', null, fuzz, 1], ['rubbish', null, fuzz, +(process.env.SEED || 2)], ...Object.keys(KINDS).map((k) => ['kind', k])], res = new Map(), left = [...jobs];
  await Promise.all(Array.from({ length: 4 }, () => new Promise((done, no) => {
    const w = new Worker(fileURLToPath(import.meta.url)); let job;
    const next = () => { job = left.shift(); if (job) w.postMessage(job); else { w.terminate(); done(); } };
    w.on('message', (m) => { res.set(job, m); next(); }); w.on('error', no); next();
  })));
  const [all, other, mend, ...junk] = jobs.slice(0, 5).map((j) => res.get(j));
  check(`versions 1 to 25 at all levels, ${all.n} codes`, !all.bad.length, all.bad);
  if (other) check(`${other.n} codes that OpenCV wrote: numbers, capital letters, bytes`, !other.bad.length, other.bad); else out.push('     OpenCV isn’t here, so there are no codes from another writer');
  check(`${mend.n} blocks with as many errors as can be corrected`, !mend.bad.length, mend.bad.slice(0, 4)); check('too many errors are noticed', mend.fooled === 0, mend.fooled);
  for (const j of junk) check(`${j.n} pictures of rubbish and of damaged codes, ${j.read} of them read, the slowest in ${j.slowest.toFixed(0)} ms`, !j.bad.length && j.slowest < 1500, j.bad);
  // What somebody may call it with by mistake
  const odd = [[], [null, 10, 10], [new Uint8Array(5), 100, 100], [new Uint8Array(100), NaN, 3], [new Uint8Array(1e4), 100, -100], [new Uint8Array(1e4), 1e9, 1e9], ['text', 30, 30], [[], 0, 0], [new Float64Array(1e4).fill(NaN), 100, 100], [{ length: 1e9 }, 100, 100]];
  check('a wrong call gives null', odd.every((a) => Scan.read(...a) === null));
  const straight = Scan.make('mirrored', { level: 'Q' }), turned = straight.map((_, y) => straight.map((row) => row[y])); check('a mirrored picture', text(Scan.read(film(turned, { w: 400, h: 300 }), 400, 300)) === 'mirrored');
  check('too much for one code', Scan.make(new Uint8Array(3000)) === null);
  const long = [154, 192, 193].map((n) => Scan.make(new Uint8Array(n).fill(200), { level: 'L' }).length); check('the longest code of a device takes 49x49 cells', long[1] === 49 && long[0] <= 49 && long[2] === 53, long);
  let read = 0, theirs = 0, many = 0;
  out.push(`\n     ${'of ' + MANY + ' pictures each'.padEnd(38)} read${process.env.COMPARE ? '   OpenCV' : ''}`);
  for (const job of jobs.slice(5)) { const r = res.get(job), k = job[1], least = LEAST[k] ?? 90; read += r.read; many += MANY; theirs += r.other || 0; const ok = !r.wrong && r.read >= Math.floor((MANY * least) / 100); if (!ok) wrong++; out.push(`${ok ? '    ' : 'BAD '} ${k.padEnd(42)} ${String(r.read).padStart(4)}${r.other === null ? '' : String(r.other).padStart(9)}${r.wrong ? `   ${r.wrong} read as something else` : ''}${r.missed.length ? '   missed ' + r.missed.slice(0, 8).join(' ') : ''}`); }
  out.push(`     ${'all'.padEnd(42)} ${String(read).padStart(4)}${process.env.COMPARE ? String(theirs).padStart(9) : ''}   of ${many}\n`);
  // How long a picture of 1280x720 takes, when nothing else of this test runs any more. Other programs may be busy, so the least of a few counts.
  const blank = [[0]], r = random(4), page = new Uint8Array(1280 * 720).fill(230); for (let y = 8; y < 712; y += 11) for (let x = 0; x < 1280; x += 2) if ((x >> 4) % 7) for (let j = 0; j < 7; j++) if (r() < 0.35) page[(y + j) * 1280 + x] = page[(y + j) * 1280 + x + 1] = 30;
  const cells = new Uint8Array(1280 * 720).map((_, i) => Math.imul(((i % 1280) / 7 | 0) * 7919 + ((i / 8960) | 0) * 104729, 2654435761) >>> 31 ? 220 : 30);
  const times = { 'a code in good light': take(Scan, 'straight, in good light', 1).gray, 'a code on a filmed screen': take(Scan, 'a filmed screen, bad webcam', 1).gray, 'a large code': take(Scan, 'large, versions 18 to 25', 1).gray, 'a wall, no code': film(blank, { cell: 9 }), 'a page full of text, no code': page, 'only noise': film(blank, { cell: 9, noise: 40 }), 'black and white cells, no code': cells };
  for (const [k, g] of Object.entries(times)) { const t = []; for (let i = 0; i < 25; i++) { const a = performance.now(); P.find(g, 1280, 720); t.push(performance.now() - a); } t.sort((a, b) => a - b); if (t[0] > 45) wrong++; out.push(`${t[0] > 45 ? 'BAD ' : '    '} ${k.padEnd(42)} ${t[0].toFixed(0).padStart(4)} ms, in the middle ${t[12].toFixed(0)}`); }
  console.log(`${wrong ? 'BAD ' : 'ok  '} scan: ${wrong} wrong, ${((performance.now() - t0) / 1000).toFixed(0)} s\n${out.join('\n')}`);
  process.exit(wrong ? 1 : 0);
}
