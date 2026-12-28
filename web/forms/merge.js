// Two versions of a form become one. It goes question by question and answer by answer, and gives the same whichever side comes first.
'use strict';

(() => {
const { pack, same, derive, read, write, used, NAMES } = Forms;
const GROUPS = ['options', 'rows', 'cols'], WORDS = ['title', 'about', 'text', 'low', 'high', 'thanks', 'back', 'shut', 'why', 'alt'];

/** Puts two forms together that were made from `b`. With `undo`, what `x` says goes first, and nothing is kept aside. */
function join(b, x, y, { undo = false } = {}) {
  const kept = {};
  const least = (p, q) => (pack(p) <= pack(q) ? p : q);
  /** One thing that both may have changed. Of two texts the one that sorts last is taken, and the other is kept to be looked at. */
  function pick(p, q, r, of, what) {
    if (same(q, r) || same(r, p)) return q;
    if (same(q, p)) return r;
    if (undo) return q;
    if (q === undefined || r === undefined) return q ?? r;
    if (what === 'order') return q < r ? q : r;
    const [lost, won] = pack(q) < pack(r) ? [q, r] : [r, q];
    if (WORDS.includes(what) && typeof lost === 'string' && typeof won === 'string' && !won.includes(lost)) kept[derive(of, what, lost)] = { of, what, text: lost };
    return won;
  }
  function fields(p, q, r, of) {
    if (q === r || same(r, p)) return q;
    if (same(q, p)) return r;
    const out = {};
    for (const k of new Set([...Object.keys(q), ...Object.keys(r)])) {
      const v = GROUPS.includes(k) ? group(p?.[k] || {}, q[k] || {}, r[k] || {}, of) : pick(p?.[k], q[k], r[k], of, k);
      if (v !== undefined) out[k] = v;
    }
    // One took it out and the other one went on writing in it, so it stays.
    if (out.gone && !p?.gone && !undo) { const stays = q.gone ? r : q; if (!stays.gone && wrote(p || {}, stays)) delete out.gone; }
    return out;
  }
  const wrote = (p, q) => [...new Set([...Object.keys(p), ...Object.keys(q)])].some((k) => k !== 'order' && k !== 'gone' && !same(p[k], q[k]));
  function group(p, q, r, of) {
    const out = {};
    for (const k of new Set([...Object.keys(q), ...Object.keys(r)])) {
      const [a, m, n] = [p[k], q[k], r[k]];
      let v;
      if (m && n) v = fields(a, m, n, of || k);
      else { const one = m || n; v = !a ? one : same(one, a) || (undo && !m) ? undefined : one; } // taken out by one side, and changed by the other
      if (v) out[k] = v;
    }
    return Object.keys(out).length || !of ? out : undefined;
  }

  // An answer is there, was deleted, or was never there.
  const answers = {}, gone = {}, state = (d, k) => (d.answers[k] ? 'there' : d.gone[k] ? 'gone' : 'none');
  for (const k of new Set([x, y].flatMap((d) => [...Object.keys(d.answers), ...Object.keys(d.gone)]))) {
    const [s, m, n] = [b, x, y].map((d) => state(d, k)), [p, q, r] = [b, x, y].map((d) => d.answers[k]);
    const isSame = (t, o, u, v) => t === u && (t !== 'there' || same(o, v));
    let from;
    if (isSame(n, r, s, p) || isSame(m, q, n, r)) from = x; else if (isSame(m, q, s, p)) from = y;
    else if (undo) from = x;
    else if (m === 'gone' || n === 'gone') { gone[k] = 1; continue; } else if (!q || !r) from = q ? x : y;
    else from = q.at !== r.at ? (q.at > r.at ? x : y) : least(q, r) === q ? x : y; // somebody changed their answers and sent them again
    if (from.answers[k]) answers[k] = from.answers[k]; else if (from.gone[k]) gone[k] = 1;
  }

  const items = group(b.items, x.items, y.items), form = fields(b.form, x.form, y.form, 'form') || {};
  const seen = { ...x.seen };
  for (const k in y.seen) seen[k] = Math.max(y.seen[k], seen[k] || 0);
  const more = {}, pictures = { ...y.pictures, ...x.pictures };
  for (const k in y.pictures) if (x.pictures[k]) pictures[k] = least(x.pictures[k], y.pictures[k]);
  for (const k of new Set([...Object.keys(x.more), ...Object.keys(y.more)])) { const v = pick(b.more[k], x.more[k], y.more[k], 'form', k); if (v !== undefined) more[k] = v; }
  const left = {};
  for (const k of new Set([...Object.keys(x.kept), ...Object.keys(y.kept)])) { const [p, q, r] = [b, x, y].map((d) => d.kept[k]); if (q && r) left[k] = least(q, r); else if (!p) left[k] = q || r; }
  const out = { id: x.id === y.id ? x.id : x.id === b.id ? y.id : y.id === b.id ? x.id : least(x.id, y.id), form, items, pictures, answers, gone, kept: { ...left, ...kept }, seen, more };
  return whole(out, [x, y, b]);
}
/** An answer to something that the other side has deleted brings it back, marked as taken out, so that it can still be read. */
function whole(doc, from) {
  let items = doc.items;
  const pictures = { ...doc.pictures };
  for (const [q, s] of used(doc)) {
    const there = items[q], find = (f) => { for (const d of from) { const o = f(d.items[q]); if (o) return o; } return null; };
    if (!there) { const o = best(from.map((d) => d.items[q])); if (o) items = { ...items, [q]: { ...o, gone: 1 } }; }
    const now = items[q]; if (!now) continue;
    for (const what of GROUPS) for (const k of s) if (!now[what]?.[k] && find((o) => o?.[what]?.[k])) { const o = best(from.map((d) => d.items[q]?.[what]?.[k])); items = { ...items, [q]: { ...items[q], [what]: { ...items[q][what], [k]: { ...o, gone: 1 } } } }; }
  }
  for (const o of [doc.form, ...Object.values(items)]) if (o.pic && !pictures[o.pic]) for (const d of from) if (d.pictures[o.pic]) { pictures[o.pic] = d.pictures[o.pic]; break; }
  return { ...doc, items, pictures };
}
/** The same one whichever side it comes from. */
const best = (l) => l.filter(Boolean).sort((a, b) => (pack(a) < pack(b) ? -1 : 1))[0];

// `seen` says which edits a version has in it: for each opening of the file, how many times it had something new to save.
/** If a version has all that another one has. Only the newest names are kept in a file, so one that is older than all of them is known. */
function under(a, b) {
  let first;
  return Object.keys(a).every((k) => {
    if ((b[k] || 0) >= a[k]) return true;
    if (k in b) return false;
    if (first === undefined) { const all = Object.keys(b).sort(); first = all.length < NAMES ? '' : all[0]; }
    return k < first;
  });
}
const sameSeen = (a, b) => under(a.seen, b.seen) && under(b.seen, a.seen);
/** Changed without an editor that counts, so the versions don't say anything about it. */
const plain = (b, x, y) => sameSeen(b, x) || sameSeen(b, y);
/** What is here and what somebody else saved, as one. `had` are versions from before, and the newest one that both know all of is what
 *  they were made from. Who has everything already doesn't merge again. */
function meet(had, mine, other) {
  const old = under(other.seen, mine.seen), ahead = under(mine.seen, other.seen);
  if (old && ahead) { const bare = (d) => { const w = new TextDecoder().decode(write({ ...d, seen: {} })); return w; }; return bare(mine) <= bare(other) ? mine : other; }
  if (old || ahead) return old ? mine : other;
  const sum = (d) => Object.values(d.seen).reduce((n, v) => n + v, 0), name = (d) => pack(d.seen);
  const fits = had.filter((d) => under(d.seen, mine.seen) && under(d.seen, other.seen)).sort((p, q) => sum(q) - sum(p) || (name(p) < name(q) ? -1 : name(p) > name(q) ? 1 : 0));
  return join(fits[0] || had[had.length - 1], mine, other);
}
function order(a, b) { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; }
const bytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b || 0));

function merge(base, one, other, older = []) {
  [base, one, other] = [base, one, other].map(bytes);
  if (!order(one, other) || !order(other, base)) return one;
  if (!order(one, base)) return other;
  if (order(one, other) > 0) [one, other] = [other, one];
  const [b, x, y] = [base, one, other].map(read);
  if (plain(b, x, y)) return write(join(b, x, y));
  return write(meet([...(older || []).map((o) => read(bytes(o))), b], x, y));
}
/** If more versions than `base` are needed to put these two together. */
merge.wants = (base, one, other) => {
  const [b, x, y] = [base, one, other].map((d) => read(bytes(d)));
  if (plain(b, x, y) || under(x.seen, y.seen) || under(y.seen, x.seen)) return false;
  const both = {};
  for (const [k, n] of Object.entries(x.seen)) if (y.seen[k]) both[k] = Math.min(n, y.seen[k]);
  return !sameSeen(b, { seen: both });
};

Object.assign(Forms, { merge, join, meet, sameBytes: (a, b) => !order(a, b) });
})();
