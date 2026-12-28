// The files, the dates, finding, rows and sums for editing. node web/photos/tests/format.mjs
import { P, F, J, text, bytes, random, tests } from './load.mjs';
const t = tests('format'), at = (s) => { const v = F.when(s); const [d, c = '00:00:00'] = v.split('T'); return Date.parse(`${d}T${c}Z`) / 1000; };

// the file
{
  const doc = F.make({ out: ['d1'], seen: { a: 3 }, more: { later: { x: 1 } } });
  doc.pics.set('p2', F.pic({ id: 'p2', star: 1, note: 'By the sea\nwith <b>Ana</b>', when: '2024-03-05T14:30:12', also: ['2023-01-01'], place: [38.7, -9.1], was: 'abc', more: { mood: 'good' } }));
  doc.albums.set('a1', F.album({ id: 'a1', name: 'Coast', note: 'n', cover: 'p2', by: 'own', made: 5, pics: [['p2', 'V'], ['p1', 'M']], more: { zz: [1] } }));
  const b = F.write(doc), again = F.read(b);
  t.same('the same again', text(F.write(again)), text(b));
  t.same('how it looks', text(b), '{"alphotos":1,"lines":2,"out":["d1"],"seen":{"a":3},"later":{"x":1}}\n{"album":"a1","name":"Coast","note":"n","cover":"p2","by":"own","made":5,"pics":[["p1","M"],["p2","V"]],"zz":[1]}\n{"pic":"p2","star":1,"note":"By the sea\\nwith <b>Ana</b>","when":"2024-03-05T14:30:12","also":["2023-01-01"],"place":[38.7,-9.1],"was":"abc","mood":"good"}\n');
  const S = (o) => J(F.show(o)), old = bytes(text(b).replace('"later"', '"show":{"order":"old","secs":12,"warp":3},"later"')); t.same('the slide show is kept, with what isn’t known', [F.read(old).show, text(F.write(F.read(old)))], [{ order: 'old', secs: 12, warp: 3 }, text(old)]);
  t.same('only what isn’t as always, and nothing odd', [S(F.SHOW), S({ secs: '5', order: 'x', fill: 1, films: 1e9, __proto__: 1 }), S(null), S([1])], ['{}', '{"fill":1}', '{}', '{}']);
  const m = (x, y) => F.read(P.merge(...[{}, x, y].map((show) => F.write(F.make({ show: F.show(show) }))))).show; t.same('each setting merges on its own', [m({ secs: 9 }, { order: 'new' }), m({ secs: 9 }, { secs: 7 }), m({ again: 0 }, { warp: 1 })], [{ order: 'new', secs: 9 }, { secs: 9 }, { again: 0, warp: 1 }]);
  t.same('an empty one', F.read(new Uint8Array()).pics.size, 0); t.same('a blank one', F.write(F.read(P.blank())).length, P.blank().length);
  t.fails('cut off', () => F.read(b.subarray(0, b.length - 5)), /damaged/); t.fails('without its last line', () => F.read(bytes(text(b).split('\n').slice(0, 2).join('\n') + '\n')), /cut off/);
  t.fails('newer', () => F.read(bytes('{"alphotos":2}\n')), /newer version/); t.fails('something else', () => F.read(bytes('hello')), /isn’t a file/); t.fails('a line of an unknown kind', () => F.read(bytes('{"alphotos":1,"lines":1}\n{"person":"x"}\n')), /Update/);
  t.same('odd values', F.lineOf(F.pic({ id: 'x', star: 'yes', note: 5, when: '2024-02-30', place: [100, 0], also: 7 })), '{"pic":"x","star":1}');
  const R = random(3); let ok = true;
  for (let i = 0; i < 4000; i++) { const c = b.slice(); for (let k = R.int(4); k >= 0; k--) c[R.int(c.length)] = R.int(256); try { F.write(F.read(c)); } catch (e) { if (e.constructor !== Error) { ok = false; t.check('a damaged file', false, e.stack); } } }
  t.check('damaged ones never crash', ok);
  const p = P.preview(b); t.same('for the preview', [p.title, p.paras], ['Photos', ['Coast, 2', '1 favourite']]); t.check('for finding', P.text(b).includes('Coast') && P.text(b).includes('By the sea'));
}
// where something stands
{
  const R = random(9);
  for (let i = 0; i < 300; i++) {
    let a = F.joined(F.album({ id: 'a' }), Array.from({ length: 1 + R.int(30) }, (_, k) => `p${k}`)), now = F.sorted(a);
    for (let k = 0; k < 20; k++) { const ids = now.filter(() => R.yes(0.2)), before = R.yes(0.8) ? R.of(now) : null, want = (() => { const stay = now.filter((x) => !ids.includes(x)), j = before === null || ids.includes(before) ? stay.length : stay.indexOf(before); return [...stay.slice(0, j), ...ids, ...stay.slice(j)]; })(); if (!ids.length) continue; a = F.moved(a, now, ids, before); now = F.sorted(a); t.same(`order ${i}`, now, want); }
    t.check('texts stay short', [...a.pics.values()].every((k) => k.length < 45));
  }
  let a = F.moved(F.joined(F.album({ id: 'a' }), ['a', 'b', 'c']), ['a', 'b', 'c'], ['c'], 'a'); a = F.joined(a, ['d', 'e']); t.same('new ones go to the end', F.sorted(a), ['c', 'a', 'b', 'd', 'e']);
  let big = F.moved(F.joined(F.album({ id: 'b' }), Array.from({ length: 20000 }, (_, k) => `p${k}`)), Array.from({ length: 20000 }, (_, k) => `p${k}`), ['p5'], 'p1'); t.same('20,000 in an album', F.sorted(big).slice(0, 4), ['p0', 'p5', 'p1', 'p2']);
}
// what was learned
{
  const doc = P.facts.make(); doc.packs.set('abcd', 'drive1');
  for (let i = 0; i < 20000; i++) doc.facts.set(`f${i}`, P.fact({ id: `f${i}`, is: 'a1b2c3d4e5f60718', t: 1.7e9 - i * 5000, how: 1, w: 4000, h: 3000, kind: 'jpeg', hue: 'a1b2c3', pack: 'abcd', camera: i % 2 ? 'NIKON D750' : 'Pixel 8', lat: i % 3 ? 38.71389 : null, lon: i % 3 ? -9.13933 : null, zone: 60 }));
  let t0 = performance.now(); const b = P.facts.write(doc), t1 = performance.now(), again = P.facts.read(b), t2 = performance.now();
  t.check('20,000 the same again', text(P.facts.write(again)) === text(b)); t.same('one of them', J(again.facts.get('f4')), J(doc.facts.get('f4')));
  t.say(`20,000 pictures: ${(b.length / 1e6).toFixed(2)} MB, written in ${(t1 - t0).toFixed()} ms, read in ${(t2 - t1).toFixed()} ms`);
  const pics = new Map([['x', { is: 'a', data: bytes('one') }], ['b', { is: 'b', data: bytes('three') }]]), s = P.small.write({ key: 'abcd', pics }), r = P.small.read(s);
  t.same('small pictures', [r.key, text(r.pics.get('x').data), text(r.pics.get('b').data)], ['abcd', 'one', 'three']); t.fails('cut off', () => P.small.read(s.subarray(0, s.length - 1)), /damaged/); t.fails('or something else', () => P.small.read(bytes('hello')), /damaged/);
  t.fails('a newer one isn’t made empty by a merge', () => P.facts.merge(new Uint8Array(), b, bytes('{"alfacts":9,"lines":0}\n')), /newer/);
}
// dates
const now = Date.UTC(2026, 11, 28, 12) / 1000, span = (q) => P.dates.find(q, now).dates.map((d) => d.name).join();
for (const [n, want] of [['IMG_20240305_143012.jpg', '2024-03-05T14:30:12'], ['PXL_20240305_143012345.MP.jpg', '2024-03-05T14:30:12'], ['Screenshot 2024-03-05 at 14.30.12.png', '2024-03-05T14:30:12'], ['IMG-20240305-WA0001.jpg', '2024-03-05T00:00:00'], ['DSC01234.JPG', null], ['123456789012345.jpg', null], ['20241399_1.jpg', null]]) { const d = P.dates.fromName(n); t.same(n, d && P.dates.toText(d.t), want); }
for (const [q, want] of [['march 2024', 'March 2024'], ['last summer', 'Summer 2026'], ['before 2020', 'Before 2020'], ['between march 2019 and june 2020', 'March 2019 to June 2020'], ['2019-2021', '2019 to 2021'], ['christmas 2022', 'Christmas 2022'], ['may', 'Every May'], ['two years ago', '2024'], ['IMG_1234', '']]) t.same(q, span(q), want);
// finding
{
  const it = (o) => ({ name: 'IMG_20240712_1.jpg', note: '', t: at('2024-07-12T10:00:00'), lat: 38.72, lon: -9.14, fact: { camera: 'NIKON D750', kind: 'jpeg', w: 4, h: 3 }, how: 1, star: 0, hide: 0, video: false, folder: 'Trips', ...o }), hit = (q, o = {}, albums = ['Zürich 2024']) => { const x = it(o); return P.finding.hits(P.finding.parse(q, now), x, P.finding.wordsOf(x, albums)); };
  for (const q of ['july 2024', 'summer 2024', 'lisbon', 'Portugal', 'nikon', 'zurich', 'lisbon july 2024', 'trips', '20240712', 'pictures', 'photos of lisbon', 'pictures from july', '2024 nikon']) t.check(`finds “${q}”`, hit(q));
  for (const q of ['august 2024', 'paris', 'videos', 'favourites', 'lisbon 2023', 'isbon', 'canon']) t.check(`doesn’t find “${q}”`, !hit(q));
  t.check('a caption', hit('grandma cake', { note: 'The cake\nof Grandma' })); t.check('a video', hit('videos', { video: true })); t.check('a favourite', hit('favorites', { star: 1 }));
  t.same('the nearest towns', [P.finding.near(48.85, 2.35).name, P.finding.near(-33.87, 151.2).name, P.finding.near(0, -30), P.finding.near(-17, 179.99)?.land], ['Paris', 'Sydney', null, 'Fiji']);
}
// rows
{
  const R = random(5);
  for (let k = 0; k < 60; k++) {
    let s = 1.7e9; const list = Array.from({ length: 1 + R.int(600) }, () => ({ t: (s -= R.yes(0.7) ? R.int(4000) : R.int(4e5)), ratio: R.of([1.5, 0.66, 1.33, 0.75, 1.78, 6, 0.1, undefined]) })), width = 260 + R.int(1800);
    for (let level = 0; level < 5; level++) {
      const L = new P.Layout(list, { width, level }), name = `rows ${k} ${width} ${level}`; let next = 0, y = -1;
      for (const r of L.rows) { t.check(name + ' are in order', r.from === next && r.to > r.from && r.y > y, r); next = r.to; y = r.y + r.h; for (let i = r.from; i < r.to; i++) { const e = L.X[i] + L.W[i]; if (!(L.W[i] > 0 && L.X[i] >= 0 && e <= width + 0.6)) t.check(name + ' fit', false, [i, L.X[i], L.W[i], r.h, width]); if (i > r.from && L.X[i] < L.X[i - 1] + L.W[i - 1]) t.check(name + ' lie on each other', false, i); } }
      t.check(name + ' have all', next === list.length); t.check(name + ' heads', L.heads.every((h, i) => h.w > 0 && (!i || h.y >= L.heads[i - 1].y)));
      const i = R.int(list.length), b = L.box(i); t.same(name + ' at a point', L.near(b.x + b.w / 2, b.y + b.h / 2), i);
    }
  }
}
// editing
{
  const E = P.editing, R = random(8);
  for (let k = 0; k < 3000; k++) {
    let e = { ...E.PLAIN, turn: R.int(4), flip: R.int(2), angle: R.r() * 90 - 45, crop: R.yes(0.5) ? { x: R.r() - 0.5, y: R.r() - 0.5, w: 0.05 + R.r() * 0.95, h: 0.05 + R.r() * 0.95 } : null }; const w = 100 + R.int(5000), h = 100 + R.int(5000), f = E.frame(e, w, h);
    t.check('no empty corners', E.within(f.x, f.y, f.w * 0.9999, f.h * 0.9999, f.W, f.H, f.angle) && f.w > 0 && f.h > 0, [e, w, h, f]);
    const a = E.sizeOf(e, w, h); e = E.turnRight(e); const b = E.sizeOf(e, w, h); t.check('a quarter swaps the sides', Math.abs(a[0] - b[1]) <= 1 && Math.abs(a[1] - b[0]) <= 1, [a, b]);
  }
  t.same('four quarters are none', E.turnRight(E.turnRight(E.turnRight(E.turnRight({ ...E.PLAIN, crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } })))), { ...E.PLAIN, crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } });
  t.same('what EXIF calls it', [E.exifTurn(1, { turn: 1, flip: 0 }), E.exifTurn(1, { turn: 2, flip: 0 }), E.exifTurn(1, { turn: 3, flip: 0 }), E.exifTurn(1, { turn: 0, flip: 1 }), E.exifTurn(6, { turn: 3, flip: 0 }), E.exifTurn(6, { turn: 1, flip: 0 })], [6, 3, 8, 2, 1, 3]);
  const px = Uint8ClampedArray.of(10, 100, 200, 255, 128, 128, 128, 7); t.same('no change changes nothing', [...E.tint(px.slice(), E.PLAIN)], [...px]);
  const grey = E.tint(px.slice(), E.look(E.PLAIN, 'grey')); t.check('grey is grey', grey[0] === grey[1] && grey[1] === grey[2] && grey[3] === 255 && grey[7] === 7, [...grey]);
  const one = (o) => E.tint(px.slice(), { ...E.PLAIN, ...o }); t.check('lighter', one({ light: 40 })[4] > 128 && one({ light: -40 })[4] < 128); t.check('warmer', one({ warmth: 50 })[4] > one({ warmth: 50 })[6]);
  const all = Uint8ClampedArray.from({ length: 1024 }, (_, i) => (i % 4 === 3 ? 255 : i >> 2)); for (const [id] of E.LOOKS) { const o = E.tint(all.slice(), E.look(E.PLAIN, id)); let up = true; for (let i = 4; i < 1024; i += 4) if (o[i] < o[i - 4]) up = false; t.check(`${id || 'none'} keeps the order of light and dark`, up); }
}
t.end();
