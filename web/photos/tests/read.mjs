// What pictures and films say about themselves, copies that say nothing, and turning without packing again.
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { P, tests, random } from './load.mjs';
import { film, box, cat, u32, u16 } from './boxes.mjs';
const t = tests('read'), at = (n) => new URL(`./media/${n}`, import.meta.url), file = (n) => new Blob([readFileSync(at(n))]), R = P.reader, W = P.writer;
const date = (x) => x.date && P.dates.toText(x.date.t), here = [38.71389, -9.13933];
const words = async (blob) => new TextDecoder('latin1').decode(await blob.arrayBuffer());

for (const n of ['camera.jpg', 'camera.png', 'camera.webp', 'turned.jpg', 'camera.avif']) {
  const x = await R.read(file(n)), up = n === 'turned.jpg';
  t.same(`${n} date`, date(x), '2024-03-05T14:30:12'); t.same(`${n} zone`, x.date?.zone, 60); t.same(`${n} place`, x.place, here); t.same(`${n} camera`, x.camera, 'NIKON D750');
  t.same(`${n} size`, [x.w, x.h], up ? [40, 60] : [60, 40]); t.same(`${n} lens`, [x.lens, x.f, x.iso, x.focal, x.exposure], ['50mm f/1.8', 2.8, 400, 50, 0.004]);
}
{ const x = await R.read(file('xmp.png')); t.same('a date in XMP', date(x), '2019-07-08T09:10:11'); t.same('a place in XMP', x.place, [38.70833, -9.13933]); }
for (const n of ['plain.jpg', 'plain.webp', 'plain.gif', 'plain.bmp']) { const x = await R.read(file(n)); t.same(`${n}`, [x.w, x.h, x.date, x.place, x.camera], [60, 40, null, null, null]); }
for (const [o, want] of [[{ android: true }, ['2024-03-05T13:30:12', true, [38.7139, -9.1394], 'Pixel 8', 1920, 1080]], [{ apple: true, turned: true }, ['2024-03-05T14:30:12', undefined, [38.7139, -9.1394], 'Apple iPhone 15', 1080, 1920]], [{ clock: 0, front: true }, [null, undefined, null, null, 1920, 1080]]]) {
  const x = await R.read(new Blob([film(o)])); t.same('a film', [date(x), x.date?.utc, x.place, x.camera, x.w, x.h], want); t.same('how long it is', x.long, 62.5);
}
{ // a film of 3 GB, where only the parts at the top are read
  let got = 0; const head = film({ android: true }), small = new Uint8Array(head), v = new DataView(small.buffer), size = 3e9, from = 16 + 4;
  const top = cat(small.subarray(0, 20), u32(1), 'mdat', u32(0, size + 16)), rest = small.subarray(20 + 508); void v; void from;
  const total = top.length + size + rest.length, slice = (a, b) => { const o = new Uint8Array(Math.max(0, Math.min(b, total) - a)); got += o.length; for (let i = 0; i < o.length; i++) { const p = a + i; o[i] = p < top.length ? top[p] : p >= top.length + size ? rest[p - top.length - size] : 0; } return new Blob([o]); };
  const x = await R.read({ size: total, slice }); t.same('a film of 3 GB', [date(x), x.camera], ['2024-03-05T13:30:12', 'Pixel 8']); t.check('of which little is read', got < 400000, got);
}

// copies that say nothing
for (const n of ['camera.jpg', 'turned.jpg', 'camera.png', 'xmp.png', 'camera.webp', 'camera.avif', 'plain.gif', 'plain.jpg', 'plain.webp', 'plain.bmp']) {
  const old = file(n), a = await R.read(old), c = await W.bare(old), x = await R.read(c), s = await words(c);
  t.same(`${n} says nothing`, [x.date, x.place, x.camera, x.lens], [null, null, null, undefined]); t.same(`${n} keeps its shape`, [x.w, x.h], [a.w, a.h]);
  t.check(`${n} has no words left`, !/secret|NIKON|2024:|2019-|D750|50mm/.test(s), s.slice(0, 300));
}
{ const c = await W.bare(file('turned.jpg'), { date: 1709649012, zone: 60 }), x = await R.read(c); t.same('the date can stay', [date(x), x.date.zone, x.place, x.camera, x.w], ['2024-03-05T14:30:12', 60, null, null, 40]); }
{ // what a phone puts behind the picture
  const c = await words(await W.bare(new Blob([readFileSync(at('turned.jpg')), 'ftypmp42 secret film']))); t.check('nothing behind the picture', !c.includes('secret') && c.endsWith('\xff\xd9')); }
for (const o of [{ android: true }, { apple: true }]) { const b = new Blob([film(o)]), c = await W.bare(b), x = await R.read(c); t.same('a film says nothing', [x.date, x.place, x.camera, c.size], [null, null, null, b.size]); t.check('and has no words', !/Pixel|iPhone|38\.7/.test(await words(c))); }
await t.failsLater('a film with more in it is refused', () => W.bare(new Blob([film({ walk: true })])), /more than picture and sound/);
await t.failsLater('and one that isn’t known', () => W.bare(new Blob(['\x1a\x45\xdf\xa3 something'])), /can’t be taken out/);
// the pixels are the same
for (const n of ['camera.jpg', 'turned.jpg', 'camera.png', 'camera.webp', 'camera.avif', 'plain.gif']) {
  const c = new Uint8Array(await (await W.bare(file(n))).arrayBuffer()), sum = (input, kind) => execFileSync('convert', [`${kind}:-`, '-depth', '8', 'rgb:-'], { input, maxBuffer: 1e8 }).toString('base64').slice(0, 9000);
  const kind = n.split('.')[1]; t.check(`${n} looks the same`, sum(readFileSync(at(n)), kind) === sum(c, kind));
}

// EXIF for an edited picture
for (const n of ['camera.jpg', 'camera.png', 'camera.webp', 'camera.avif']) {
  const old = await W.exifOf(file(n)); t.check(`${n} has EXIF`, !!old); if (!old) continue;
  for (const [plain, kind] of [['plain.jpg', 'jpeg'], ['xmp.png', 'png'], ['plain.webp', 'webp']]) {
    const x = await R.read(await W.withExif(file(plain), W.patched(old, { turn: 1, w: 30, h: 20, place: false, small: false })));
    t.same(`${n} to ${kind}`, [x.kind, date(x), x.camera, x.lens, x.w, x.h], [kind, '2024-03-05T14:30:12', 'NIKON D750', '50mm f/1.8', 60, 40]); if (plain !== 'xmp.png') t.same('without the place', x.place, null);
    const y = await R.read(await W.withExif(file(plain), W.patched(old, { turn: 1 }))); t.same('with the place', y.place, here);
  }
}
{ const b = await W.withExif(file('plain.webp'), W.fresh({ date: 1709649012 })), out = execFileSync('convert', ['webp:-', 'info:-'], { input: new Uint8Array(await b.arrayBuffer()) }).toString(); t.check('others can read it', out.includes('60x40'), out); }
{ const x = await R.read(await W.withExif(file('plain.jpg'), W.fresh({ date: 1709649012, zone: -210, camera: 'Pixel 8', place: [-33.8688, 151.2093], turn: 6 }))); t.same('EXIF of our own', [date(x), x.date.zone, x.camera, x.place, x.turn], ['2024-03-05T14:30:12', -210, 'Pixel 8', [-33.8688, 151.2093], 6]); }
// turning
for (const n of ['camera.jpg', 'turned.jpg', 'plain.jpg']) { const b = await W.turned(file(n), 8), x = await R.read(b), a = await R.read(file(n)); t.same(`${n} turned`, [x.turn, x.w, x.h, date(x)], [8, 40, 60, date(a)]); }
t.same('a PNG can’t be', await W.turned(file('camera.png'), 8), null);

// damage: never a crash, and never for long
const r = random(4); let slow = 0;
const all = [...readdirSync(at('.')).map((n) => new Uint8Array(readFileSync(at(n)))), film({ android: true }), film({ apple: true })];
for (let i = 0; i < 6000; i++) {
  let b = r.of(all).slice(); if (r.yes(0.3)) b = b.slice(0, r.int(b.length)); for (let k = r.int(8); k >= 0 && b.length; k--) b[r.int(b.length)] = r.of([0, 255, 128, r.int(256)]);
  const t0 = performance.now();
  try { const x = await R.read(new Blob([b])); if (x.w !== undefined && !(x.w > 0)) throw new Error('size'); if (x.date && !Number.isFinite(x.date.t)) throw new Error('date'); } catch (e) { t.check('a damaged one', false, e.stack); }
  try { await W.bare(new Blob([b])); } catch (e) { t.check('a damaged one says why', e.constructor === Error || e instanceof RangeError, e.stack); }
  slow = Math.max(slow, performance.now() - t0);
}
t.check('none takes long', slow < 300, slow);
t.same('how long a round of a moving picture is', await Promise.all(['moves.gif', 'moves.webp', 'moves.png', 'plain.gif', 'plain.jpg', 'camera.webp'].map((n) => R.loops(file(n)))), [1.1, 1.4, 1.4, 0, 0, 0]);
{ const b = readFileSync(at('moves.gif')), G = random(4); for (let i = 0; i < 2000; i++) { const c = b.slice(0, G.yes(0.5) ? G.int(b.length) : b.length); for (let k = 0; k < 4 && c.length; k++) c[G.int(c.length)] = G.int(256); try { await R.loops(new Blob([c])); } catch (e) { t.check('a damaged one', false, e.stack); } } }
void box; void u16;
t.end();
