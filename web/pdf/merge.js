// Two versions of one file become one, if what was changed goes together: marks, fields and pages, each by its own number.
// If both changed the same thing, this says so, and Drive keeps both versions.
'use strict';

(() => {
const { Doc, Dict, Stream, Ref, Trouble, order, write } = Pdf;
const no = () => new Trouble('Both versions changed the same thing in this PDF, so both are kept.', 'clash');
const LISTS = new Set(['Annots', 'Kids', 'Fields', 'OCGs', 'OFF', 'ON', 'CO']);
const PARTS = ['AcroForm', 'OCProperties', 'Annots', 'Pages'];
const equal = (a, b) => a.length === b.length && order(a, b) === 0;
const starts = (a, b) => a.length >= b.length && equal(a.subarray(0, b.length), b);

/** How an object is written, to compare it. Streams count with all their bytes. */
const textOf = (x) => (x === null || x === undefined ? '' : x instanceof Stream ? (() => { const d = x.dict.copy(); d.map.delete('Length'); return `${write(d, true)} ${x.body.length} ${Pdf.fileMark(x.body)}`; })() : write(x, true));
function mapped(x, map) {
  if (x instanceof Ref) return map.has(x.num) ? new Ref(map.get(x.num)) : x.gen ? new Ref(x.num) : x;
  if (Array.isArray(x)) return x.map((v) => mapped(v, map));
  if (x instanceof Dict) { const d = new Dict(x.doc); for (const [k, v] of x.map) d.map.set(k, mapped(v, map)); return d; }
  if (x instanceof Stream) return new Stream(mapped(x.dict, map), x.body);
  return x;
}

function merge(base, one, other) {
  if (equal(one, other)) return one; if (equal(base, one)) return other; if (equal(base, other)) return one;
  const [a, z] = order(one, other) <= 0 ? [one, other] : [other, one]; // the same on every computer
  const B = new Doc(base), X = new Doc(a), Y = new Doc(z);
  if ([B, X, Y].some((d) => d.repaired || d.shift || (d.pages && d.loose))) throw new Trouble('A damaged PDF can’t be merged, so both versions are kept.', 'clash');
  const root = (d) => d.trailer.raw('Root'); if (!(root(B) instanceof Ref) || root(X)?.num !== root(B).num || root(Y)?.num !== root(B).num) throw no();
  // Only what is still in use counts. Tables and packs are different in every file.
  const packs = (d) => Pdf.reached(d), bs = packs(B), xs = packs(X), ys = packs(Y);
  const bt = new Map(), text = (d, set, n, c) => { if (!set.has(n)) return ''; if (!c.has(n)) c.set(n, textOf(mapped(d.object(n), none))); return c.get(n); }, none = new Map(), xt = new Map(), yt = new Map(), T = { b: (n) => text(B, bs, n, bt), x: (n) => text(X, xs, n, xt), y: (n) => text(Y, ys, n, yt) };

  // New objects of the second version get numbers nobody has, unless both have the same one already.
  let top = Math.max(B.top, X.top, Y.top);
  const map = new Map(), names = new Map(), id = (d, n) => { const x = d.object(n); if (!(x instanceof Dict)) return null; const k = x.get(x.name('Type') === 'Page' ? 'ALDL_Id' : 'NM'); return typeof k === 'string' ? k : null; };
  const twice = new Set(); for (const [d, set] of [[X, xs], [Y, ys]]) { const had = new Set(); for (const n of set) { const k = id(d, n); if (k) had.has(k) ? twice.add(k) : had.add(k); } }
  for (const n of xs) if (!bs.has(n)) { const k = id(X, n); if (k && !twice.has(k)) names.set(k, n); }
  for (const n of ys) { if (bs.has(n)) continue; const k = id(Y, n), had = k && names.get(k); if (had) map.set(n, had); }
  // A part of the file that was written inside of another one, and that both made an object of its own, such as the list of fields.
  const origin = new Map();
  for (const n of bs) { if (T.x(n) === T.b(n) || T.y(n) === T.b(n)) continue; const o = B.object(n), p = X.object(n), q = Y.object(n); if (![o, p, q].every((v) => v instanceof Dict)) continue; for (const k of PARTS) { const u = p.raw(k), v = q.raw(k); if (u instanceof Ref && v instanceof Ref && !bs.has(u.num) && !bs.has(v.num) && xs.has(u.num) && ys.has(v.num)) { map.set(v.num, u.num); origin.set(u.num, o.get(k)); } } }
  // What hangs on a mark that both have is the same too, if it reads the same.
  const fresh = [...ys].filter((n) => !bs.has(n) && !map.has(n)).sort((p, q) => p - q), plain = new Map();
  for (const n of [...xs].sort((p, q) => p - q)) if (!bs.has(n) && !names.has(id(X, n))) { const t = T.x(n); if (!plain.has(t)) plain.set(t, n); }
  for (const n of fresh) { const t = T.y(n), had = plain.get(t); if (had !== undefined && X.object(had) instanceof Stream && !/ \d+ 0 R/.test(t)) map.set(n, had); }
  for (const n of fresh) if (!map.has(n)) map.set(n, xs.has(n) || X.table.has(n) || bs.has(n) ? ++top : n);
  const back = new Map(); for (const [k, v] of map) back.set(v, k);

  const x = (n) => (xs.has(n) ? mapped(X.object(n), none) : undefined), y = (n) => { const k = back.has(n) ? back.get(n) : bs.has(n) ? n : null; return k !== null && ys.has(k) ? mapped(Y.object(k), map) : undefined; }, b = (n) => (bs.has(n) ? mapped(B.object(n), none) : undefined);
  const did = { x: (n) => bs.has(n) && textOf(x(n)) !== T.b(n), y: (n) => bs.has(n) && textOf(y(n)) !== T.b(n) };
  // A page counts as changed too if the list of its marks, or one of them, is another one.
  const asked = { x: new Set(), y: new Set() }; // marks that were answered
  for (const n of xs) if (!bs.has(n) && X.object(n) instanceof Dict && X.object(n).raw('IRT') instanceof Ref) asked.x.add(X.object(n).raw('IRT').num);
  for (const n of ys) if (!bs.has(n) && Y.object(n) instanceof Dict && Y.object(n).raw('IRT') instanceof Ref) asked.y.add(Y.object(n).raw('IRT').num);
  const touched = (side, n) => { if (!bs.has(n) || asked[side].has(n)) return true; const get = side === 'x' ? x : y; if (get(n) === undefined) return false; if (!did[side](n)) { const d = get(n), l = d instanceof Dict && d.name('Type') === 'Page' ? d.raw('Annots') : null, list = l instanceof Ref ? (did[side](l.num) ? null : get(l.num)) : l; if (list === null && l instanceof Ref) return true; return Array.isArray(list) && list.some((r) => r instanceof Ref && get(r.num) !== undefined && (did[side](r.num) || asked[side].has(r.num))); } return true; };

  const key = (v) => (v instanceof Ref ? `r${v.num}` : write(v, true)), num = (v) => (v instanceof Ref ? v.num : null);
  function lists(o, p, q) {
    const O = o.map(key), P = p.map(key), Q = q.map(key), all = new Map([...o, ...p, ...q].map((v) => [key(v), v])), common = (l, m) => l.filter((k) => m.includes(k)), sp = new Set(P), sq = new Set(Q);
    const px = common(P, O).join() === common(O, P).join(), qy = common(Q, O).join() === common(O, Q).join();
    if (!px && !qy && common(P, Q).join() !== common(Q, P).join()) throw no();
    const gone = new Set(O.filter((k) => { const n = num(all.get(k)); return (!sp.has(k) && !(n !== null && sq.has(k) && touched('y', n))) || (!sq.has(k) && !(n !== null && sp.has(k) && touched('x', n))); }));
    const lead = px ? Q : P, add = px ? P : Q, out = lead.slice();
    // What only the other one has comes behind the same neighbour as there.
    add.forEach((k, i) => { if (out.includes(k)) return; let at = 0; for (let j = i - 1; j >= 0; j--) { const w = out.indexOf(add[j]); if (w >= 0) { at = w + 1; break; } } out.splice(at, 0, k); });
    return out.filter((k) => !gone.has(k)).map((k) => all.get(k));
  }
  function values(o, p, q, k, deep) {
    const s = [o, p, q].map((v) => (v === undefined ? '' : write(v, true)));
    const list = LISTS.has(k) && [o ?? [], p ?? [], q ?? []].every(Array.isArray); // what one took out and the other changed stays, so a list is always looked at
    if (s[1] === s[2] || (!list && s[2] === s[0])) return p; if (!list && s[1] === s[0]) return q;
    if (k === 'M' || k === 'ModDate') return String(p ?? '') > String(q ?? '') ? p : q;
    if (list) return lists(o ?? [], p ?? [], q ?? []);
    if (deep < 6 && p instanceof Dict && q instanceof Dict && (o === undefined || o instanceof Dict)) return dicts(o || new Dict(B), p, q, deep + 1);
    if (k === 'Count') return p; // counted below
    throw no();
  }
  function dicts(o, p, q, deep = 0) {
    const d = new Dict(B);
    for (const k of new Set([...o.map.keys(), ...p.map.keys(), ...q.map.keys()])) { const v = values(o.raw(k), p.raw(k), q.raw(k), k, deep); if (v !== undefined) d.map.set(k, v); }
    if (d.has('Kids') && d.has('Count') && write(p.raw('Kids'), true) !== write(q.raw('Kids'), true)) d.set('Count', d.raw('Kids').length);
    return d;
  }
  const refs = (l) => Array.isArray(l) && l.length > 0 && l.every((r) => r instanceof Ref);
  const changed = new Map(), all = new Set([...bs, ...xs, ...[...ys].map((n) => (map.has(n) ? map.get(n) : n))]);
  for (const n of [...all].sort((p, q) => p - q)) {
    const o = origin.has(n) ? origin.get(n) ?? new Dict(B) : b(n), p = x(n), q = y(n), s = [o, p, q].map(textOf);
    let v;
    if (o === undefined && (p === undefined || q === undefined)) v = p ?? q;
    else if (s[1] === s[2]) v = p;
    else if ((s[1] === s[0] || s[2] === s[0]) && ![o, p, q].every((d) => d instanceof Dict && [...LISTS].some((k) => d.has(k))) && ![o, p, q].every((l) => refs(l))) v = s[2] === s[0] ? p : q;
    else if (p === undefined || q === undefined) v = p ?? q; // one took it out and one changed it, so it stays, if somebody still names it
    else if (o === undefined && p instanceof Dict && p.name('Type') === 'Page') v = dicts(new Dict(B), p, q);
    else if (o === undefined) { // both have taken in the same new mark, and one went on with it
      const m = (w) => (w instanceof Dict && typeof w.get('M') === 'string' ? w.get('M') : ''); v = m(q) > m(p) ? q : p;
    } else if (p instanceof Dict && q instanceof Dict && o instanceof Dict) v = dicts(o, p, q); else if ([o, p, q].every(refs)) v = lists(o, p, q); else throw no();
    if (textOf(v) !== s[0] || origin.has(n)) changed.set(n, v === undefined ? null : v);
  }
  const tail = B.trailer.copy(), i = ['Info'].map((k) => values(...[B, X, Y].map((d, w) => { const v = d.trailer.raw(k); return v === undefined ? undefined : mapped(v, w === 2 ? map : none); }), k, 0))[0];
  tail.set('Info', i); B.trailer = tail;
  for (const [n, v] of changed) if (v !== null) B.changed.set(n, own(v, B)); B.list = null;
  if (!B.pages.length) throw no();
  // If both only wrote behind the version before, so does this, and a signature on it stays good for what it was on.
  if (![B, X, Y].some((d) => d.lock) && starts(one, base) && starts(other, base)) return Pdf.append(B, B.changed, tail);
  return Pdf.clean(B);
}
function own(x, doc) { if (Array.isArray(x)) return x.map((v) => own(v, doc)); if (x instanceof Dict) { const d = new Dict(doc); for (const [k, v] of x.map) d.map.set(k, own(v, doc)); return d; } if (x instanceof Stream) return new Stream(own(x.dict, doc), x.body); return x; }
Object.assign(Pdf, { merge });
})();
