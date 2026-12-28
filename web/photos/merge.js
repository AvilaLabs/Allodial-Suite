// Puts the edits of two versions into one, picture by picture and album by album. The result is the same whichever side comes first.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, { order } = F;
const J = JSON.stringify, same = (a, b) => a === b || J(a) === J(b), none = (v) => v === undefined || v === '' || v === 0;

let calm = false; // while something is undone: what somebody did since then stays, and what is undone isn't put beside it
/** One value, and the other one if both sides changed it to something. */
function both(b, x, y) {
  if (calm) return [same(x, b) ? y : x];
  if (same(x, y) || same(y, b)) return [x];
  if (same(x, b)) return [y];
  if (none(x) || none(y)) return [none(x) ? y : x];
  return order(J(x), J(y)) <= 0 ? [x, y] : [y, x];
}
const one = (b, x, y) => both(b, x, y)[0];
function unknown(b = {}, x = {}, y = {}) {
  const out = {};
  for (const k of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) { const v = one(b[k], x[k], y[k]); if (v !== undefined) out[k] = v; }
  return Object.keys(out).length ? out : F.NOTHING;
}
/** What is in a list on either side, without what one of them took out. */
function union(b = [], x = [], y = []) { const [B, X, Y] = [b, x, y].map((l) => new Set(l)); return [...new Set([...x, ...y])].filter((v) => !B.has(v) || (X.has(v) && Y.has(v))).sort(order); }
/** Two names that both sides gave are both there. */
function names(b, x, y) {
  const [v, w] = both(b, x, y);
  if (w === undefined) return v;
  const all = [...new Set([...v.split(' / '), ...w.split(' / ')])].sort(order).join(' / ');
  return all.length <= F.LIMIT.name ? all : v;
}

/** Which lines of two texts belong together, as pairs of numbers. */
function pairs(a, b) {
  let from = 0, ea = a.length, eb = b.length;
  while (from < ea && from < eb && a[from] === b[from]) from++;
  while (ea > from && eb > from && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const out = Array.from({ length: from }, (_, i) => [i, i]), n = ea - from, m = eb - from;
  if (n && m && n * m <= 4e6) {
    const T = new Uint32Array((n + 1) * (m + 1)), w = m + 1;
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i * w + j] = a[from + i] === b[from + j] ? T[(i + 1) * w + j + 1] + 1 : Math.max(T[(i + 1) * w + j], T[i * w + j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) if (a[from + i] === b[from + j]) out.push([from + i++, from + j++]); else if (T[(i + 1) * w + j] >= T[i * w + j + 1]) i++; else j++;
  }
  for (let i = 0; ea + i < a.length; i++) out.push([ea + i, eb + i]);
  return out;
}
/** Captions go line by line. Where both sides changed the same lines, both are there, one after the other. */
function note(b, x, y) {
  if (x === y || y === b) return x;
  if (x === b) return y;
  if (!x || !y) return calm ? x : x || y;
  const [L, A, B] = [b, x, y].map((s) => (s ? s.split('\n') : [])), pa = new Map(pairs(L, A)), pb = new Map(pairs(L, B)), out = [];
  let i = 0, j = 0, k = 0;
  const part = (i2, j2, k2) => {
    const [o, p, q] = [L.slice(i, i2), A.slice(j, j2), B.slice(k, k2)].map((l) => l.join('\n')), [np, nq, no] = [j2 - j, k2 - k, i2 - i];
    [i, j, k] = [i2, j2, k2];
    if (np === nq && p === q) { if (np) out.push(p); return; }
    if (np === no && p === o) { if (nq) out.push(q); return; }
    if (nq === no && q === o) { if (np) out.push(p); return; }
    if (calm) { if (np) out.push(p); return; }
    if (!np || !nq) { out.push(np ? p : q); return; }
    const [s, t] = order(p, q) < 0 ? [p, q] : [q, p];
    out.push(...(`\n${s}\n`.includes(`\n${t}\n`) ? [s] : `\n${t}\n`.includes(`\n${s}\n`) ? [t] : [s, t]));
  };
  for (let n = 0; n < L.length; n++) if (pa.has(n) && pb.has(n)) { part(n, pa.get(n), pb.get(n)); out.push(L[n]); i = n + 1; j = pa.get(n) + 1; k = pb.get(n) + 1; }
  part(L.length, A.length, B.length);
  return out.join('\n');
}

/** What was said about one picture, in two versions. Somebody who said nothing is an empty one. */
function pic(b, x, y) {
  if (F.lineOf(x) === F.lineOf(y) || F.lineOf(y) === F.lineOf(b)) return x;
  if (F.lineOf(x) === F.lineOf(b)) return y;
  const [when, other] = both(b.when, x.when, y.when);
  return F.pic({ id: x.id, star: one(b.star, x.star, y.star), hide: one(b.hide, x.hide, y.hide), note: note(b.note, x.note, y.note), when, also: [...union(b.also, x.also, y.also), ...(other ? [other] : [])], place: one(b.place, x.place, y.place), was: one(b.was, x.was, y.was), more: unknown(b.more, x.more, y.more) });
}
const NONE = F.album({ id: 'none' });
function members(b, x, y) {
  const out = new Map();
  for (const id of new Set([...x.keys(), ...y.keys()])) {
    const [had, in1, in2] = [b, x, y].map((m) => m.has(id));
    if (in1 && in2) out.set(id, one(b.get(id) || '', x.get(id), y.get(id)));
    else if (!had) out.set(id, in1 ? x.get(id) : y.get(id)); // new on one side. What was in it before and isn't any more on one side was taken out
  }
  return out;
}
function album(b, x, y) {
  const [X, Y] = [F.lineOf(x), F.lineOf(y)];
  if (X === Y) return x;
  if (b) { const B = F.lineOf(b); if (X === B) return y; if (Y === B) return x; }
  b ??= NONE;
  const pics = members(b.pics, x.pics, y.pics), cover = one(b.cover, x.cover, y.cover);
  return F.album({ id: x.id, name: names(b.name, x.name, y.name), note: note(b.note, x.note, y.note), cover: pics.has(cover) ? cover : undefined, by: one(b.by, x.by, y.by), made: one(b.made, x.made, y.made), pics, more: unknown(b.more, x.more, y.more) });
}
/** If somebody put something into an album, other than to take pictures out or to put them in order. */
const touched = (b, a) => a.name !== b.name || a.note !== b.note || !same(a.more, b.more) || [...a.pics.keys()].some((id) => !b.pics.has(id));

/** The slide show, each setting on its own. What nobody changed is as it always is. */
function show(b, x, y) {
  const [B, X, Y] = [b, x, y].map((s) => ({ ...F.SHOW, ...s })), out = {};
  for (const k of new Set([...Object.keys(X), ...Object.keys(Y)])) out[k] = one(B[k], X[k], Y[k]);
  return F.show(out);
}

/** Two whole files. Nothing in `b`, `x` and `y` is changed, and what stays the same is the same object. */
function docs(b, x, y) {
  const pics = new Map(), albums = new Map();
  for (const id of new Set([...x.pics.keys(), ...y.pics.keys()])) { const [o, p, q] = [b, x, y].map((d) => d.pics.get(id) || F.EMPTY(id)), r = pic(o, p, q); if (!F.isPlain(r)) pics.set(id, r); }
  for (const id of new Set([...x.albums.keys(), ...y.albums.keys()])) {
    const [o, p, q] = [b, x, y].map((d) => d.albums.get(id));
    if (p && q) albums.set(id, album(o, p, q)); else if (!o || touched(o, p || q)) albums.set(id, p || q);
  }
  const seen = { ...x.seen };
  for (const [k, n] of Object.entries(y.seen)) seen[k] = Math.max(n, seen[k] || 0);
  for (const k of Object.keys(seen).sort().slice(0, -NAMES)) delete seen[k];
  return F.make({ pics, albums, seen, out: union(b.out, x.out, y.out), show: show(b.show, x.show, y.show), more: unknown(b.more, x.more, y.more) });
}

// ---- who has seen what ---------------------------------------------------------------------------------------------------
// Two windows that have the file open have often taken in what the other one wrote, and the version that Drive takes for the common
// one can be older than that. So the file says which edits are in it, for each opening how many times it had something new to save.

const NAMES = 100;
function under(a, b) {
  let first;
  return Object.keys(a).every((k) => {
    if ((b[k] || 0) >= a[k]) return true;
    if (k in b) return false;
    if (first === undefined) { const all = Object.keys(b).sort(); first = all.length < NAMES ? '' : all[0]; }
    return k < first; // only the newest names are kept, so one that is older than all of them is known
  });
}
const sameSeen = (a, b) => under(a.seen, b.seen) && under(b.seen, a.seen), plain = (b, x, y) => sameSeen(b, x) || sameSeen(b, y);
const bytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b || 0));
function compare(a, b) { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; }

/** The newest versions of which two others have everything. */
function newest(had, x, y) {
  const total = (d) => Object.values(d.seen).reduce((n, v) => n + v, 0), name = (d) => J(Object.entries(d.seen).sort()), top = [];
  const fits = had.filter((d) => under(d.seen, x) && under(d.seen, y)).map((d) => [total(d), d]).sort((a, b) => b[0] - a[0]);
  for (const [, d] of fits) if (!top.some((t) => under(d.seen, t.seen))) top.push(d);
  return top.length ? top.sort((a, b) => order(name(a), name(b))) : [had[0]];
}
/** Several versions as one, each two of them put together from what they have in common. */
const common = (had, top) => top.reduce((a, b) => docs(common(had, newest(had, a.seen, b.seen)), a, b));
/** What is open here and what somebody else saved. Who has everything already doesn't merge again, or two would go on for ever. */
function meet(had, mine, other) {
  const old = under(other.seen, mine.seen), ahead = under(mine.seen, other.seen);
  if (old && ahead) { const naked = (d) => F.write({ ...d, seen: {} }); return compare(naked(mine), naked(other)) <= 0 ? mine : other; }
  if (old || ahead) return old ? mine : other;
  return docs(common(had, newest(had, mine.seen, other.seen)), mine, other);
}

P.merge = function merge(base, first, other, older = []) {
  [base, first, other] = [base, first, other].map(bytes);
  if (!compare(first, other) || !compare(other, base)) return first;
  if (!compare(first, base)) return other;
  if (compare(first, other) > 0) [first, other] = [other, first];
  const [b, x, y] = [base, first, other].map(F.read);
  return F.write(plain(b, x, y) ? docs(b, x, y) : meet([...older.map((o) => F.read(bytes(o))), b], x, y));
};
/** If older versions than `base` are needed to put these two together. */
P.merge.wants = (base, first, other) => {
  const [b, x, y] = [base, first, other].map((d) => F.read(bytes(d)));
  if (plain(b, x, y) || under(x.seen, y.seen) || under(y.seen, x.seen)) return false;
  const shared = {};
  for (const [k, n] of Object.entries(x.seen)) if (y.seen[k]) shared[k] = Math.min(n, y.seen[k]);
  return !sameSeen(b, { seen: shared });
};
/** `now` without the step that led from `before` to `after`. What was changed since in the same place stays as it is. */
function undone(kind, after, now, before) { calm = true; try { return (kind === 'albums' ? album : pic)(after, now, before); } finally { calm = false; } }
P.merging = { docs, meet, compare, undone, union, NAMES };
})();
