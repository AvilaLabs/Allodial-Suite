// Puts the edits of two versions into one, person by person and field by field. The result is the same whichever side comes first.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, { KINDS, PARTS, NONE, order } = F;
const J = JSON.stringify, same = (a, b) => a === b || J(a) === J(b), none = (v) => v === undefined || v === '';

let calm = false; // while something is undone: what somebody wrote since then stays, and what is undone isn't put beside it
/** One value, and the other one if both sides changed it to something. */
function both(b, x, y) {
  if (calm) return [same(x, b) ? y : x];
  if (same(x, y) || same(y, b)) return [x];
  if (same(x, b)) return [y];
  if (none(x) || none(y)) return [none(x) ? y : x];
  return order(J(x), J(y)) <= 0 ? [x, y] : [y, x];
}
const one = (b, x, y) => both(b, x, y)[0];
/** What this version doesn't know, key by key. */
function unknown(b = {}, x = {}, y = {}) {
  const out = {};
  for (const k of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) { const v = one(b[k], x[k], y[k]); if (v !== undefined) out[k] = v; }
  return out;
}
/** What is in a list on either side, without what one of them took out. */
function union(b, x, y) { const [B, X, Y] = [b, x, y].map((l) => new Set(l)); return [...new Set([...x, ...y])].filter((v) => !B.has(v) || (X.has(v) && Y.has(v))); }

/** The order of two lists as one. Who moved something decides, and what only the other one has comes after what it stood behind there. */
function ordered(b, x, y) {
  const X = new Set(x), Y = new Set(y), B = new Set(b), all = (v) => X.has(v) && Y.has(v) && B.has(v), was = J(b.filter(all)), [mx, my] = [x, y].map((l) => J(l.filter(all)) !== was);
  const [first, other] = (mx !== my ? mx : order(J(x), J(y)) <= 0) ? [x, y] : [y, x], out = [...first], had = new Set(first);
  other.forEach((v, i) => { if (had.has(v)) return; had.add(v); out.splice(i ? out.indexOf(other[i - 1]) + 1 : 0, 0, v); });
  return out;
}

/** Labels that two people wrote for the same thing. */
function words(b, x, y) {
  const [v, w] = both(b, x, y);
  if (w === undefined) return v;
  const all = [...new Set([...v.split(' / '), ...w.split(' / ')])].sort(order).join(' / ');
  return all.length <= F.LIMIT.label ? all : v;
}
const BASE = Object.freeze({ label: '', value: '' });
/** One number, address or date. If both sides changed what it says, there are two of them. */
function item(kind, b, x, y) {
  const { id: _, label: l0, value: v0, ...m0 } = b || BASE, { id, label: l1, value: v1, ...m1 } = x, { id: _2, label: l2, value: v2, ...m2 } = y;
  const label = words(l0, l1, l2), more = unknown(m0, m1, m2), make = (value, id) => ({ id, label, value, ...more });
  if (PARTS[kind] && b && !same(v1, v2) && !same(v0, v1) && !same(v0, v2)) {
    const keys = new Set([v0, v1, v2].flatMap((v) => Object.keys(v))), out = {};
    let clash = false;
    for (const k of keys) { const [v, w] = both(v0[k], v1[k], v2[k]); if (w !== undefined) clash = true; if (v !== undefined) out[k] = v; }
    if (!clash) return [make(F.value(kind, out), id)];
  }
  const [v, w] = both(v0, v1, v2);
  return w === undefined ? [make(v, id)] : [make(v, id), make(w, `${id.split('--')[0].slice(0, 40)}--${F.hash(J(w))}`)];
}
function items(kind, b, x, y) {
  if (same(x, y) || same(y, b)) return x;
  if (same(x, b)) return y;
  const [B, X, Y] = [b, x, y].map((l) => new Map(l.map((i) => [i.id, i]))), out = new Map(), extra = [], what = (i) => J([i.label, i.value]);
  for (const id of new Set([...X.keys(), ...Y.keys()])) {
    const p = B.get(id), q = X.get(id), r = Y.get(id);
    if (q && r) { const [v, w] = item(kind, p, q, r); out.set(id, v); if (w) extra.push([id, w]); } else if (!p || !same(p, q || r)) out.set(id, q || r);
  }
  // Both wrote down the same number, each on their own.
  const mine = new Map();
  for (const [id, i] of X) if (!B.has(id) && !Y.has(id)) { const k = what(i); mine.set(k, [...(mine.get(k) || []), id].sort(order)); }
  for (const id of [...Y.keys()].filter((i) => !B.has(i) && !X.has(i)).sort(order)) { const twin = mine.get(what(Y.get(id)))?.shift(); if (twin) out.delete(order(twin, id) < 0 ? id : twin); }
  const list = ordered(...[b, x, y].map((l) => l.map((i) => i.id))).filter((id) => out.has(id)).map((id) => out.get(id));
  for (const [id, i] of extra) if (!list.some((o) => o.id === i.id || same(o.value, i.value))) list.splice(list.findIndex((o) => o.id === id) + 1, 0, i);
  return list;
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
/** Notes go line by line. Where both sides changed the same lines, both are there, one after the other. */
function note(b, x, y) {
  if (x === y || y === b) return x;
  if (x === b) return y;
  if (!x || !y) return calm ? x : x || y;
  const [L, P, Q] = [b, x, y].map((s) => (s ? s.split('\n') : [])), px = new Map(pairs(L, P)), py = new Map(pairs(L, Q)), out = [];
  let i = 0, j = 0, k = 0;
  const part = (i2, j2, k2) => {
    const [o, p, q] = [L.slice(i, i2), P.slice(j, j2), Q.slice(k, k2)].map((l) => l.join('\n')), [np, nq, no] = [j2 - j, k2 - k, i2 - i];
    [i, j, k] = [i2, j2, k2];
    if (np === nq && p === q) { if (np) out.push(p); return; }
    if (np === no && p === o) { if (nq) out.push(q); return; }
    if (nq === no && q === o) { if (np) out.push(p); return; }
    if (calm) { if (np) out.push(p); return; }
    if (!np || !nq) { out.push(np ? p : q); return; }
    const [s, t] = order(p, q) < 0 ? [p, q] : [q, p];
    out.push(...(`\n${s}\n`.includes(`\n${t}\n`) ? [s] : `\n${t}\n`.includes(`\n${s}\n`) ? [t] : [s, t]));
  };
  for (let n = 0; n < L.length; n++) if (px.has(n) && py.has(n)) { part(n, px.get(n), py.get(n)); out.push(L[n]); i = n + 1; j = px.get(n) + 1; k = py.get(n) + 1; }
  part(L.length, P.length, Q.length);
  return out.join('\n');
}

const bare = (p) => F.with(p, { gone: undefined, into: undefined });
/** If somebody did something to a person, other than to take a label away. */
function touched(b, p) {
  if (F.lineOf(b) === F.lineOf(p)) return false;
  const less = p.labels.every((l) => b.labels.includes(l));
  return F.lineOf(less ? F.with(p, { labels: b.labels }) : p) !== F.lineOf(b);
}
const EMPTY = F.person({ id: 'empty' });
/** One person in two versions. `b` is what both were made from, if there was one. */
function person(b, x, y) {
  const [X, Y] = [F.lineOf(x), F.lineOf(y)];
  if (X === Y) return x;
  if (b) { const B = F.lineOf(b); if (X === B) return y; if (Y === B) return x; }
  let gone, into;
  if (x.gone && y.gone) { gone = Math.max(x.gone, y.gone); into = one(undefined, x.gone === gone ? x.into : undefined, y.gone === gone ? y.into : undefined); } else if (x.gone || y.gone) { const [g, o] = x.gone ? [x, y] : [y, x]; if (b && !b.gone && !touched(b, o)) ({ gone, into } = g); }
  b ??= EMPTY;
  const name = {}, also = [];
  for (const k of new Set([...F.NAME, ...Object.keys(x.name), ...Object.keys(y.name)])) { const [v, w] = both(b.name[k], x.name[k], y.name[k]); if (v !== undefined) name[k] = v; if (w !== undefined && k !== 'order' && F.NAME.includes(k)) also.push([k, w]); }
  const list = (k) => union(...[b, x, y].map((p) => p[k])), kept = union(...[b, x, y].map((p) => p.also.map(J))).map((s) => JSON.parse(s));
  const pics = new Map([...x.pics, ...y.pics].map((p) => [F.picName(p), p])), names = [b, x, y].map((p) => p.pics.map(F.picName)), left = new Set(union(...names)), raw = new Set(list('vcard'));
  const out = { id: x.id, name, labels: list('labels'), star: one(b.star, x.star, y.star), note: note(b.note, x.note, y.note), pics: ordered(...names).filter((n) => left.has(n)).map((n) => pics.get(n)), also: [...kept, ...also], vcard: ordered(b.vcard, x.vcard, y.vcard).filter((s) => raw.has(s)), gone, into, more: unknown(b.more, x.more, y.more) };
  for (const k of KINDS) out[k] = items(k, b[k], x[k], y[k]);
  return F.person(out);
}

/** Two whole books. The people of `b`, `x` and `y` are never changed, and those that stay the same are the same objects. */
function books(b, x, y) {
  const people = new Map();
  for (const id of new Set([...x.people.keys(), ...y.people.keys()])) {
    const o = b.people.get(id), p = x.people.get(id), q = y.people.get(id);
    if (p && q) people.set(id, p === q ? p : person(o, p, q));
    else { const left = p || q; if (!o || (left !== o && (left.gone ? touched(bare(o), bare(left)) : touched(o, left)))) people.set(id, left); } // even one that is put away, if it was edited before
  }
  // One side joined somebody with a person whom the other side deleted, or joined the other way round. Each left the last one to the other, so one stays.
  const joined = (d, p, q) => d.people.get(p)?.into === q && d.people.has(q) && !d.people.get(q).gone, left = (d, p, q) => d.people.has(p) && !d.people.get(p).gone && !!d.people.get(q)?.gone;
  for (const id of [...people.keys()].sort(order)) {
    const p = people.get(id), q = p.gone && p.into ? people.get(p.into) : null;
    if (q?.gone && ((joined(x, id, q.id) && left(y, id, q.id)) || (joined(y, id, q.id) && left(x, id, q.id)))) people.set(q.id, bare(q));
  }
  const labels = new Map(), used = new Set(), twins = new Map();
  for (const p of people.values()) for (const l of p.labels) used.add(l);
  for (const id of new Set([...x.labels.keys(), ...y.labels.keys()])) {
    const [o, p, q] = [b, x, y].map((d) => d.labels.get(id));
    if (p && q) labels.set(id, { ...unknown(o, p, q), id, name: words(o?.name, p.name, q.name) });
    else if (!o || used.has(id) || !same(o, p || q)) labels.set(id, p || q);
  }
  // Both made a label with the same name, each on their own.
  const fresh = (d, e) => [...d.labels.values()].filter((l) => !b.labels.has(l.id) && !e.labels.has(l.id)), named = new Map(fresh(x, y).map((l) => [l.name.toLowerCase(), l.id]));
  for (const l of fresh(y, x)) { const id = named.get(l.name.toLowerCase()); if (id) { named.delete(l.name.toLowerCase()); const [stays, goes] = [id, l.id].sort(order); twins.set(goes, stays); labels.delete(goes); } }
  if (twins.size) for (const [id, p] of people) if (p.labels.some((l) => twins.has(l))) people.set(id, F.with(p, { labels: p.labels.map((l) => twins.get(l) || l) }));
  const seen = { ...x.seen };
  for (const [k, n] of Object.entries(y.seen)) seen[k] = Math.max(n, seen[k] || 0);
  for (const k of Object.keys(seen).sort().slice(0, -NAMES)) delete seen[k];
  return F.tidy(F.make({ people, labels, seen, sort: one(b.sort, x.sort, y.sort), came: one(b.came, x.came, y.came), more: unknown(b.more, x.more, y.more), apart: union(...[b, x, y].map((d) => d.apart.map(J))).map((s) => JSON.parse(s)) }));
}

// ---- who has seen what ---------------------------------------------------------------------------------------------------
// Two people who have the book open have often taken in what the other one wrote, and the version that Drive takes for the common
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
function newest(had, one, other) {
  const total = (d) => Object.values(d.seen).reduce((n, v) => n + v, 0), name = (d) => J(Object.entries(d.seen).sort()), top = [];
  const fits = had.filter((d) => under(d.seen, one) && under(d.seen, other)).map((d) => [total(d), d]).sort((a, b) => b[0] - a[0]);
  for (const [, d] of fits) if (!top.some((t) => under(d.seen, t.seen))) top.push(d);
  return top.length ? top.sort((a, b) => order(name(a), name(b))) : [had[0]];
}
/** Several versions as one, each two of them put together from what they have in common. */
const common = (had, top) => top.reduce((a, b) => books(common(had, newest(had, a.seen, b.seen)), a, b));
/** What is open here and what somebody else saved. Who has everything already doesn't merge again, or two would go on for ever. */
function meet(had, mine, other) {
  const old = under(other.seen, mine.seen), ahead = under(mine.seen, other.seen);
  if (old && ahead) { const naked = (d) => F.write({ ...d, seen: {} }); return compare(naked(mine), naked(other)) <= 0 ? mine : other; }
  if (old || ahead) return old ? mine : other;
  return books(common(had, newest(had, mine.seen, other.seen)), mine, other);
}

C.merge = function merge(base, first, other, older = []) {
  [base, first, other] = [base, first, other].map(bytes);
  if (!compare(first, other) || !compare(other, base)) return first;
  if (!compare(first, base)) return other;
  if (compare(first, other) > 0) [first, other] = [other, first];
  const [b, x, y] = [base, first, other].map(F.read);
  return F.write(plain(b, x, y) ? books(b, x, y) : meet([...older.map((o) => F.read(bytes(o))), b], x, y));
};
/** If older versions than `base` are needed to put these two together. */
C.merge.wants = (base, first, other) => {
  const [b, x, y] = [base, first, other].map((d) => F.read(bytes(d)));
  if (plain(b, x, y) || under(x.seen, y.seen) || under(y.seen, x.seen)) return false;
  const shared = {};
  for (const [k, n] of Object.entries(x.seen)) if (y.seen[k]) shared[k] = Math.min(n, y.seen[k]);
  return !sameSeen(b, { seen: shared });
};
/** `now` without the step that led from `before` to `after`. What was changed since in the same place stays as it is. */
function undone(after, now, before) { calm = true; try { return person(after, now, before); } finally { calm = false; } }
C.merging = { person, books, meet, compare, bare, undone, NAMES, note };
})();
