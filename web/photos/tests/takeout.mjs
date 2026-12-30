// Zip files, and what comes out of Google Photos. node web/photos/tests/takeout.mjs
import { deflateRawSync, crc32 } from 'node:zlib';
import { P, tests, bytes, random } from './load.mjs';
import { cat } from './boxes.mjs';
const t = tests('takeout');
const le = (n, v) => { const b = new Uint8Array(n); let x = BigInt(v); for (let i = 0; i < n; i++) { b[i] = Number(x & 255n); x >>= 8n; } return b; };
/** A zip file, on request with the longer numbers that are for large ones. */
function zip(files, { wide = false, sizesLater = false } = {}) {
  const out = [], list = []; let at = 0;
  for (const [name, data, pack = true] of files) {
    const n = bytes(name), body = pack ? new Uint8Array(deflateRawSync(data)) : data, sum = crc32(data), flags = 0x800 | (sizesLater ? 8 : 0);
    const h = cat(le(4, 0x04034b50), le(2, 20), le(2, flags), le(2, pack ? 8 : 0), le(4, 0x58655000), le(4, sizesLater ? 0 : sum), le(4, sizesLater ? 0 : body.length), le(4, sizesLater ? 0 : data.length), le(2, n.length), le(2, 0), n);
    const x = wide ? cat(le(2, 1), le(2, 24), le(8, data.length), le(8, body.length), le(8, at)) : new Uint8Array();
    list.push(cat(le(4, 0x02014b50), le(2, 20), le(2, 20), le(2, flags), le(2, pack ? 8 : 0), le(4, 0x58655000), le(4, sum), le(4, wide ? 0xffffffff : body.length), le(4, wide ? 0xffffffff : data.length), le(2, n.length), le(2, x.length), le(2, 0), le(2, 0), le(2, 0), le(4, 0), le(4, wide ? 0xffffffff : at), n, x));
    const after = sizesLater ? cat(le(4, 0x08074b50), le(4, sum), le(4, body.length), le(4, data.length)) : new Uint8Array();
    out.push(h, body, after); at += h.length + body.length + after.length;
  }
  const dir = cat(...list), end = cat(le(4, 0x06054b50), le(4, 0), le(2, wide ? 0xffff : files.length), le(2, wide ? 0xffff : files.length), le(4, wide ? 0xffffffff : dir.length), le(4, wide ? 0xffffffff : at), le(2, 0));
  const more = wide ? cat(le(4, 0x06064b50), le(8, 44), le(2, 45), le(2, 45), le(4, 0), le(4, 0), le(8, files.length), le(8, files.length), le(8, dir.length), le(8, at), le(4, 0x07064b50), le(4, 0), le(8, at + dir.length), le(4, 1)) : new Uint8Array();
  return cat(...out, dir, more, end);
}
const some = [['Takeout/a.txt', bytes('hello hello hello hello')], ['Takeout/ü/b.bin', Uint8Array.from({ length: 70000 }, (_, i) => i * i), false], ['Takeout/dir/', new Uint8Array(), false]];
for (const o of [{}, { wide: true }, { sizesLater: true }]) {
  const l = await P.unzip.list(new Blob([zip(some, o)])); t.same('names and sizes', l.map((x) => [x.name, x.size]), [['Takeout/a.txt', 23], ['Takeout/ü/b.bin', 70000]]);
  t.same('what is in it', [await (await l[0].open()).text(), (await l[1].open()).size], ['hello hello hello hello', 70000]);
}
await t.failsLater('not a zip', () => P.unzip.list(new Blob(['hello'])), /zip file is incomplete/); await t.failsLater('cut off', () => P.unzip.list(new Blob([zip(some).subarray(0, 3000)])), /zip file is incomplete/);
{ const b = zip(some); b[45] ^= 1; const l = await P.unzip.list(new Blob([b])); await t.failsLater('damaged inside', () => l[0].open(), /damaged/); }
{ const R = random(2), b = zip(some); for (let i = 0; i < 1500; i++) { const c = b.slice(); for (let k = R.int(5); k >= 0; k--) c[R.yes(0.5) ? b.length - 1 - R.int(200) : R.int(b.length)] = R.int(256); try { for (const x of await P.unzip.list(new Blob([c]))) await x.open(); } catch (e) { t.check('a damaged zip says so', e.constructor === Error, e.stack); } } }
t.same('the hash', await P.unzip.hash(new Blob(['abc'])), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

// which description belongs to which picture
const says = (title, o = {}) => ({ title, description: '', photoTakenTime: { timestamp: '1709649012' }, geoData: { latitude: 0, longitude: 0 }, ...o });
const G = 'Takeout/Google Photos/';
for (const [picture, json, title] of [
  ['IMG_1.jpg', 'IMG_1.jpg.json'], ['IMG_1.jpg', 'IMG_1.jpg.supplemental-metadata.json'], ['IMG_1.jpg', 'IMG_1.jpg.supplemental-me.json'], ['IMG_1.jpg', 'IMG_1.jpg.suppl.json'],
  ['IMG_1(2).jpg', 'IMG_1.jpg(2).json'], ['IMG_1(2).jpg', 'IMG_1.jpg.supplemental-metadata(2).json'], ['IMG_1-edited.jpg', 'IMG_1.jpg.supplemental-metadata.json'], ['IMG_1-edited(1).jpg', 'IMG_1.jpg.supplemental-metadata(1).json'], ['IMG_1-bearbeitet.jpg', 'IMG_1.jpg.json'],
  ['IMG_1.MP4', 'IMG_1.HEIC.supplemental-metadata.json'], ['IMG_1.JPG', 'IMG_1.jpg.json'],
  ['PXL_20240305_143012345.PORTRAIT-01.COVER~2~3.jpg', 'PXL_20240305_143012345.PORTRAIT-01.COVER~2~3.j.json'], ['Screenshot_20240305-143012_Some long app name.jpg', 'Screenshot_20240305-143012_Some long app name..json'], ['a very long name of a picture that goes on and.jpg', 'a very long name of a picture that goes on and.json', 'a very long name of a picture that goes on and on.jpg'],
]) { const p = { path: `${G}Photos from 2024/${picture}` }, m = P.takeout.match([p], [{ path: `${G}Photos from 2024/${json}`, json: says(title || picture) }]); t.check(`${picture} and ${json}`, m.found.get(p)?.about && !m.alone, P.takeout.jsonName(json)); }
{ // the number belongs to the right one
  const p = ['a.jpg', 'a(1).jpg', 'a(2).jpg'].map((n) => ({ path: `${G}Trip/${n}` })), m = P.takeout.match(p, [['a.jpg.json', 1], ['a.jpg(1).json', 2], ['a.jpg.supplemental-metadata(2).json', 3]].map(([n, i]) => ({ path: `${G}Trip/${n}`, json: says('a.jpg', { photoTakenTime: { timestamp: String(i) } }) })));
  t.same('numbers', p.map((x) => m.found.get(x).about.t), [1, 2, 3]);
}
{ // albums
  const p = ['Photos from 2024/a.jpg', 'Coast/a.jpg', 'Fotos von 2023/b.jpg', 'Untitled/c.jpg'].map((n) => ({ path: G + n }));
  const m = P.takeout.match(p, [{ path: `${G}Photos from 2024/metadata.json`, json: { title: 'Photos from 2024', description: '', access: 'protected' } }, { path: `${G}Coast/metadata.json`, json: { title: 'The coast / 2024', description: 'Windy', access: 'protected', date: {} } }, { path: `${G}Fotos von 2023/Metadaten.json`, json: { title: 'Fotos von 2023', date: {} } }, { path: `${G}Coast/shared_album_comments.json`, json: { comments: [] } }]);
  t.same('albums', p.map((x) => m.found.get(x).album), [null, { name: 'The coast / 2024', note: 'Windy' }, null, null]); t.check('it is known as such', m.takeout);
}
{ const m = P.takeout.match([{ path: 'x/a.jpg' }], [{ path: 'x/package.json', json: { name: 'x', version: '1' } }]); t.check('other JSON files are nothing', !m.takeout && !m.alone); }
const a = P.takeout.about(says('a.jpg', { description: 'By the sea\r\n', favorited: true, archived: true, geoData: { latitude: 38.71, longitude: -9.14 } })), keep = (f) => P.takeout.toKeep(a, P.fact({ id: 'x', lat: null, lon: null, ...f }));
t.same('what is kept', keep({ how: 1, t: 1709649012 + 3600 }), { note: 'By the sea', star: 1, hide: 1, place: [38.71, -9.14] });
t.same('a corrected date', keep({ how: 1, t: 1.2e9, lat: 1, lon: 1 }).when, P.dates.toText(P.dates.here(1709649012))); t.check('a missing date', !!keep({ how: 4, t: 1709649012 }).when); t.same('a place of its own', keep({ how: 1, t: 1709649012, lat: 1, lon: 1 }).place, undefined);
for (const j of [null, 5, [], { photoTakenTime: 5 }, { photoTakenTime: { timestamp: 'x' }, geoData: 'no', title: 5 }, { photoTakenTime: {}, description: {} }]) { try { P.takeout.match([{ path: 'a/b.jpg' }], [{ path: 'a/b.jpg.json', json: j }]); } catch (e) { t.check('odd JSON', false, e.stack); } }
{ const n = 30000, pics = Array.from({ length: n }, (_, i) => ({ path: `${G}Photos from ${2000 + i % 20}/IMG_${i}.jpg` })), js = pics.map((p, i) => ({ path: `${p.path}.supplemental-metadata.json`, json: says(`IMG_${i}.jpg`) })), t0 = performance.now(), m = P.takeout.match(pics, js); t.check('30,000 pictures', !m.alone && [...m.found.values()].every((x) => x.about)); t.say(`30,000 pictures matched in ${(performance.now() - t0).toFixed()} ms`); }

t.end();
