// Loads what doesn't need a page, and makes random forms, edits and answers for the other tests.
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url);
for (const f of ['base', 'fill', 'sent', 'file', 'merge', 'edit', 'sums', 'out', 'samples']) need(`../${f}.js`);
export const F = globalThis.Forms, E = F.edit;
export const words = (b) => new TextDecoder().decode(b), bytes = (s) => new TextEncoder().encode(s);

// Names of things are counted here, so that a test that fails does so again.
let named = 1;
export const from = (seed) => { named = seed * 7919 >>> 0; };
crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) { named = Math.imul(named ^ (named >>> 15), 2246822519) + 0x9e3779b9 >>> 0; a[i] = named >>> 13; } return a; };

export function tester(name) {
  let bad = 0; const t0 = performance.now();
  const check = (what, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ` ${typeof more === 'string' ? more : JSON.stringify(more)}`.slice(0, 700)}`); };
  return { check, same: (what, got, want) => check(what, JSON.stringify(got) === JSON.stringify(want), { got, want }), fail: (why) => { if (bad++ < 8) console.log(`BAD  ${why}`); }, says: (f) => { try { f(); return ''; } catch (e) { return e.message; } },
    end() { console.log(`== ${name}: ${bad} bad, ${((performance.now() - t0) / 1000).toFixed(1)} s`); process.exit(bad ? 1 : 0); } };
}
export function random(seed) {
  let s = seed * 2654435761 >>> 0;
  const next = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 2 ** 32), int = (n) => Math.floor(next() * n);
  return { next, int, one: (l) => l[int(l.length)], maybe: (p) => next() < p };
}
export const KINDS = ['short', 'long', 'email', 'number', 'choice', 'choices', 'dropdown', 'scale', 'rating', 'grid', 'date', 'time', 'text', 'section'];
/** An answer to a question that has the right form. */
export function answerTo(R, o, word) {
  const l = F.listed(o.options).map(([k]) => k), rows = F.listed(o.rows).map(([k]) => k), cols = F.listed(o.cols).map(([k]) => k);
  switch (F.FAMILY[o.kind]) {
    case 'text': return o.kind === 'email' ? `${word()}@example.org` : word();
    case 'number': return R.int(1000) / (R.maybe(0.3) ? 10 : 1);
    case 'choice': return l.length ? (o.kind === 'choices' ? l.filter(() => R.maybe(0.5)) : [R.one(l)]) : [{ other: word() }];
    case 'scale': { const [a, b] = F.scaleOf(o); return a + R.int(b - a + 1); }
    case 'grid': return rows.length && cols.length ? Object.fromEntries(rows.map((r) => [r, [R.one(cols)]])) : undefined;
    case 'date': return `2026-${String(1 + R.int(12)).padStart(2, '0')}-${String(1 + R.int(28)).padStart(2, '0')}`;
    case 'time': return `${String(R.int(24)).padStart(2, '0')}:${String(R.int(60)).padStart(2, '0')}`;
    default: return undefined;
  }
}
export function filled(R, doc, word) { const v = {}; for (const [k, o] of F.listed(doc.items)) if (R.maybe(0.8)) { const x = F.value(answerTo(R, o, word)); if (x !== undefined) v[k] = x; } return v; }
/** One edit, as somebody could make it. */
export function step(R, doc, word) {
  const all = F.listed(doc.items), pick = all.length ? R.one(all) : null, q = pick?.[0], o = pick?.[1], many = all.length;
  const n = R.int(22);
  if (!pick || n < 4) return E.addItem(doc, { ...E.fresh(R.one(KINDS)), title: word() }, R.int(many + 1)).doc;
  if (n === 4) return E.setItem(doc, q, { title: word() });
  if (n === 5) return E.setItem(doc, q, { about: word(), need: R.maybe(0.5) });
  if (n === 6) return E.removeItem(doc, q);
  if (n === 7) return E.moveItem(doc, q, R.int(many));
  if (n === 8) return E.copyItem(doc, q).doc;
  if (n === 9) return E.changeKind(doc, q, R.one(KINDS.slice(0, 12))).doc;
  if (n === 10) return E.setForm(doc, { [R.one(['title', 'about', 'thanks', 'back'])]: word() });
  if (n === 11) return o.kind === 'section' ? R.maybe(0.5) ? E.moveSection(doc, q, R.maybe(0.5) ? 1 : -1) : E.removeSection(doc, q) : E.setItem(doc, q, { check: { how: 'length', min: R.int(9) } });
  if (n < 16) {
    const what = R.one(['options', 'rows', 'cols'].filter((w) => o[w])); if (!what) return E.setItem(doc, q, { title: word() });
    const l = F.listed(o[what]), k = l.length && R.one(l)[0], m = R.int(4);
    if (!k || m === 0) return E.addIn(doc, q, what, R.int(l.length + 1), [word(), word()]).doc;
    return m === 1 ? E.setIn(doc, q, what, k, { text: word() }) : m === 2 ? E.removeIn(doc, q, what, k) : E.moveIn(doc, q, what, k, R.int(l.length));
  }
  if (n === 16) { const d = E.addPicture(doc, 'image/png', Buffer.from(word()).toString('base64')); return E.setItem(d.doc, q, { pic: d.id }); }
  if (n < 20) return E.addAnswer(doc, filled(R, doc, word), 1e12 + R.int(1e9));
  const ids = Object.keys(doc.answers); return ids.length ? E.removeAnswers(doc, [R.one(ids)]) : doc;
}
