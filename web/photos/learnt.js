// What Photos learned from the pictures, in files of its own, so that nobody has to fetch them again only to see the timeline.
// One file has the facts of all pictures, and others have a small picture of each, a few hundred in one. All of it can be made
// again from the pictures. docs/PHOTOS.md describes both. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, { order, isId, isMap } = F;
const FACTS = 1, SMALL = 1, J = JSON.stringify, KEY = /^[a-z0-9]{4,16}$/;
const HOW = { none: 0, picture: 1, video: 2, name: 3, file: 4 }; // where a date comes from. With 2 and 4 it is a moment, otherwise the clock at the place
const NONE = { fine: 0, damaged: 1, unknown: 2, large: 3 }; // why there is no small picture

const fits = (r, s) => (typeof s === 'string' && r.test(s) ? s : ''); // a missing one would be the word undefined
const num = (n, least, most, or = 0) => (Number.isFinite(n) && n >= least && n <= most ? n : or);
/** One picture. `is` is the beginning of the hash of its content, so it counts only as long as the file has that. */
function fact(o) {
  return { id: o.id, is: String(o.is || '').slice(0, 16), t: Math.round(num(o.t, -1e11, 1e11)), how: num(o.how, 0, 4) | 0, day: o.day ? 1 : 0, w: num(o.w, 1, 1e6) | 0, h: num(o.h, 1, 1e6) | 0, kind: fits(/^[a-z]{1,8}$/, o.kind), hue: fits(/^[0-9a-f]{6}$/, o.hue), pack: fits(KEY, o.pack), camera: typeof o.camera === 'string' ? F.line(o.camera, 80) : '',
    lat: o.lat !== null && o.lon !== null && F.place([o.lat, o.lon]) ? o.lat : null, lon: o.lat !== null && o.lon !== null && F.place([o.lat, o.lon]) ? o.lon : null, long: num(o.long, 0, 1e7), zone: Number.isInteger(o.zone) && Math.abs(o.zone) < 900 ? o.zone : null, none: num(o.none, 0, 9) | 0, more: isMap(o.more) ? o.more : null };
}
/** The time of a picture on the clock of the place, in seconds. A moment is shown the way the clocks here had it then. */
const wallOf = (f) => (f.how === HOW.video || f.how === HOW.file ? P.dates.here(f.t) : f.t);

const enc = (s) => new TextEncoder().encode(s);
const wrong = (what) => new Error(`${what} is damaged. Photos makes it again.`);
function parse(bytes, name, version, what) {
  let all, head;
  try { all = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split('\n'); head = JSON.parse(all[0]); } catch { throw wrong(what); }
  if (!isMap(head) || !Number.isInteger(head[name])) throw wrong(what);
  if (head[name] > version) throw Object.assign(new Error('This was written by a newer version of Photos. Update this one.'), { newer: true });
  if (all.pop() !== '' || all.length - 1 !== head.lines) throw wrong(what);
  return { head, all };
}

// ---- the facts ------------------------------------------------------------------------------------------------------------

const facts = { ending: 'alfacts', name: 'Pictures.alfacts', make: () => ({ facts: new Map(), packs: new Map() }) };
/** `doc` has facts, by picture, and packs, which says for the name of each file with small pictures what id it has in Drive. */
facts.write = (doc) => {
  const all = [...doc.facts.values()].sort((a, b) => order(a.id, b.id)), packs = [...doc.packs].sort((a, b) => order(a[0], b[0])), cams = [...new Set(all.map((f) => f.camera).filter(Boolean))].sort(order);
  const [P1, C1] = [new Map(packs.map(([k], i) => [k, i + 1])), new Map(cams.map((c, i) => [c, i + 1]))];
  const row = (f) => { const l = [f.id, f.is, f.t, f.how + (f.day ? 10 : 0), f.w, f.h, f.kind, f.hue, P1.get(f.pack) || 0, C1.get(f.camera) || 0, f.lat ?? 0, f.lon ?? 0, f.long, f.zone ?? 0, f.zone === null ? 0 : 1, f.none, f.more || 0]; while (!l[l.length - 1]) l.pop(); return J(l); };
  return enc([J({ alfacts: FACTS, lines: all.length, packs, cameras: cams }), ...all.map(row), ''].join('\n'));
};
facts.read = (bytes) => {
  if (!bytes.length) return facts.make();
  const { head, all } = parse(bytes, 'alfacts', FACTS, 'The file with what Photos knows about your pictures'), doc = facts.make();
  const packs = Array.isArray(head.packs) ? head.packs.map((x) => (Array.isArray(x) && fits(KEY, x[0]) && isId(x[1]) ? x : ['', ''])) : [], cams = Array.isArray(head.cameras) ? head.cameras : [];
  for (const [k, id] of packs) if (k) doc.packs.set(k, id);
  for (let i = 1; i < all.length; i++) {
    let l;
    try { l = JSON.parse(all[i]); } catch { throw wrong('The file with what Photos knows about your pictures'); }
    if (!Array.isArray(l) || !isId(l[0])) continue;
    const [id, is, t = 0, how = 0, w, h, kind, hue, p, c, lat = 0, lon = 0, long, zone = 0, zoned, none, more] = l;
    doc.facts.set(id, fact({ id, is, t, how: how % 10, day: how >= 10, w, h, kind, hue, pack: packs[p - 1]?.[0], camera: cams[c - 1], lat: lat || lon ? lat : null, lon: lat || lon ? lon : null, long, zone: zoned ? zone : null, none, more }));
  }
  return doc;
};
const rowOf = (f) => J(Object.entries(f));
/** Which of two is kept. Both are right about some content of the picture, and the window that shows it looks if it is the one of now. */
function better(b, x, y) {
  const [X, Y, B] = [rowOf(x), rowOf(y), b && rowOf(b)];
  if (X === Y || Y === B) return x;
  if (X === B) return y;
  if (x.is === y.is && !x.pack !== !y.pack) return x.pack ? x : y;
  return X < Y ? x : y;
}
facts.docs = (b, x, y) => {
  const out = facts.make();
  for (const id of new Set([...x.facts.keys(), ...y.facts.keys()])) {
    const [o, p, q] = [b, x, y].map((d) => d.facts.get(id));
    if (p && q) out.facts.set(id, better(o, p, q)); else if (!o || rowOf(o) !== rowOf(p || q)) out.facts.set(id, p || q);
  }
  for (const k of new Set([...x.packs.keys(), ...y.packs.keys()])) { const [p, q] = [x.packs.get(k), y.packs.get(k)]; out.packs.set(k, p && q ? (p < q ? p : q) : p || q); }
  return out;
};

// ---- the small pictures --------------------------------------------------------------------------------------------------------

const small = { ending: 'alpreview' };
/** `doc` has the name of the file, and for each picture its content and a small picture, as { is, data }. */
small.write = (doc) => {
  const all = [...doc.pics].sort((a, b) => order(a[0], b[0])), front = enc([J({ alpreview: SMALL, lines: all.length, key: doc.key, bytes: all.reduce((n, [, p]) => n + p.data.length, 0) }), ...all.map(([id, p]) => J([id, p.is, p.data.length])), ''].join('\n') + '\n');
  const out = new Uint8Array(all.reduce((n, [, p]) => n + p.data.length, front.length));
  out.set(front);
  let at = front.length;
  for (const [, p] of all) { out.set(p.data, at); at += p.data.length; }
  return out;
};
const PACK = 'A file with small pictures';
/** Where each small picture is. What it says is only the front of the file, which is given with the size of the whole. */
small.index = (front, size) => {
  let end = -1;
  for (let i = front.indexOf(10); i >= 0; i = front.indexOf(10, i + 1)) if (front[i + 1] === 10) { end = i + 1; break; }
  if (end < 0) throw wrong(PACK);
  const { head, all } = parse(front.subarray(0, end), 'alpreview', SMALL, PACK), at = new Map();
  let from = end + 1;
  for (let i = 1; i < all.length; i++) {
    let l;
    try { l = JSON.parse(all[i]); } catch { throw wrong(PACK); }
    if (!Array.isArray(l) || !isId(l[0]) || !Number.isSafeInteger(l[2]) || l[2] < 0) throw wrong(PACK);
    at.set(l[0], { is: String(l[1]).slice(0, 16), from, size: l[2] });
    from += l[2];
  }
  if (from !== size) throw wrong(PACK);
  return { key: fits(KEY, head.key), at };
};
small.read = (bytes) => { if (!bytes.length) return { key: '', pics: new Map() }; const { key, at } = small.index(bytes, bytes.length); return { key, pics: new Map([...at].map(([id, x]) => [id, { is: x.is, data: bytes.subarray(x.from, x.from + x.size) }])) }; };
small.docs = (b, x, y) => {
  const pics = new Map(), same = (p, q) => p && q && p.is === q.is && !P.merging.compare(p.data, q.data);
  for (const id of new Set([...x.pics.keys(), ...y.pics.keys()])) {
    const [o, p, q] = [b, x, y].map((d) => d.pics.get(id));
    if (p && q) pics.set(id, same(p, q) || same(o, q) ? p : same(o, p) ? q : (order(p.is, q.is) || P.merging.compare(p.data, q.data)) < 0 ? p : q);
    else if (!same(o, p || q)) pics.set(id, p || q);
  }
  return { key: x.key && y.key ? (x.key < y.key ? x.key : y.key) : x.key || y.key, pics };
};

// ---- as programs of Drive ---------------------------------------------------------------------------------------------------------

/** Drive puts two versions together with the same rules as for all files. What can't be read counts as empty, as it is made again. */
function program(it, title, about) {
  const bytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b || 0)), empty = it === facts ? facts.make() : { key: '', pics: new Map() };
  const read = (b) => { try { return it.read(bytes(b)); } catch (e) { if (e.newer) throw e; return empty; } };
  return Object.assign(it, {
    blank: () => new Uint8Array(),
    merge(base, one, other) {
      [base, one, other] = [base, one, other].map(bytes);
      const { compare } = P.merging;
      if (!compare(one, other) || !compare(other, base)) return one;
      if (!compare(one, base)) return other;
      if (compare(one, other) > 0) [one, other] = [other, one];
      return it.write(it.docs(...[base, one, other].map(read)));
    },
    preview: () => ({ title, paras: [about] }),
    text: () => '',
    imports: {}, exports: {},
    open(element) { element.append(h('div', { class: 'alp-about' }, h('h2', {}, title), h('p', {}, about))); return { changed() {}, async save() {}, unsaved: false, async close() { element.replaceChildren(); } }; },
  });
}
program(facts, 'What Photos knows', 'The date, size, place and camera of each picture, so that Photos doesn’t have to fetch them all again. You can delete this file, and Photos makes a new one.');
program(small, 'Small pictures', 'Photos shows these until the whole picture is there. You can delete this file, and Photos makes a new one.');
Object.assign(P, { facts, small, HOW, NONE, fact, wallOf });
})();
