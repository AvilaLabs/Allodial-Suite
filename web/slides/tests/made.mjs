// Decks and edits made up at random, for the tests that need no browser.
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url);
need('../convert.js'); need('../pptx-read.js'); need('../pptx-write.js');
export const S = need('../merge.js'), F = S.format, X = S.edit, T = S.themes, M = S.merging, G = S.forms;
export const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M/wn4GBgYEBAA0JAgH0a0N9AAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
export const chance = (seed) => (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
export const same = (a, b) => M.order(a, b) === 0;
const pick = (rnd, l) => l[rnd(l.length)];
export const COLOURS = ['bg', 'ink', 'soft', 'dim', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', '#336699', 'a1~40', 'ink~70'];
let n = 0;
export const id = () => 'n' + (n++).toString(36);
export function shape(rnd, words = '') {
  const kind = pick(rnd, ['text', 'shape', 'shape', 'line', 'pic', 'table']), box = [rnd(800), rnd(400), 40 + rnd(300), 40 + rnd(200)], a = {};
  if (rnd(4) === 0 && kind !== 'line' && kind !== 'table') a.turn = rnd(360);
  if (rnd(5) === 0) a.see = 10 + rnd(90);
  if (rnd(5) === 0) a.shade = 1;
  if (kind === 'shape') Object.assign(a, { form: pick(rnd, Object.keys(G.FORMS)), fill: pick(rnd, COLOURS), stroke: rnd(2) ? pick(rnd, COLOURS) : undefined, thick: 1 + rnd(5), dash: pick(rnd, [undefined, 'dash', 'dot']), flip: pick(rnd, [undefined, 'h', 'v']) });
  if (kind === 'line') Object.assign(a, { stroke: pick(rnd, COLOURS), thick: 1 + rnd(5), end: pick(rnd, [undefined, 'arrow', 'dot']), bend: pick(rnd, [undefined, 'elbow', 'curve']), flip: pick(rnd, [undefined, 'h', 'v', 'hv']) });
  if (kind === 'pic') Object.assign(a, { pic: 'pic1', crop: rnd(2) ? [0.1, 0, 0.2, 0.05] : undefined });
  if (kind === 'table') { const t = X.newTable(1 + rnd(4), 1 + rnd(4)); if (words) t.rows[0].cells[0] = F.text(words); return F.object({ id: id(), kind, box, a, table: t }); }
  return F.object({ id: id(), kind, box, a, ...(kind === 'text' || kind === 'shape' ? { text: F.text(words) } : {}) });
}
export function deck(rnd, slides = 3) {
  let d = F.make({ slides: [], pics: new Map([['pic1', { type: 'image/png', bytes: PNG }]]) });
  for (let i = 0; i < slides; i++) { const s = X.newSlide(d, pick(rnd, ['title', 'content', 'two', 'blank'])); d = X.insert(d, i, { ...s, id: 's' + id(), objects: [...s.objects.map((o) => F.object({ ...o, id: id(), text: o.text && F.text(`Words ${i}`) })), ...Array.from({ length: rnd(4) }, () => shape(rnd, 'Some text'))] }); }
  return F.read(F.write(d));
}
/** One edit, as somebody could make it. `word` gives letters that are nowhere else. */
export function edit(rnd, d, word) {
  const s = pick(rnd, d.slides), o = s.objects.length ? pick(rnd, s.objects) : null, ids = s.objects.filter(() => rnd(2)).map((q) => q.id), what = rnd(22);
  if (what < 6 && o?.text) { const p = pick(rnd, o.text), at = rnd(F.docs.length(p.runs) + 1), out = F.edit.type(X.asDoc(o.text), F.edit.caret(p.id, at), word()); return X.change(d, s.id, [o.id], (q) => ({ ...q, text: out.doc.blocks })); }
  if (what < 7 && o?.text) return X.change(d, s.id, [o.id], (q) => X.lookAll(q, { bold: 1 }));
  if (what === 7) return X.moveBy(d, s.id, ids, rnd(50) - 25, rnd(50) - 25);
  if (what === 8 && o) return X.props(d, s.id, ids, { fill: pick(rnd, COLOURS) });
  if (what === 9) return X.add(d, s.id, shape(rnd, word()));
  if (what === 10 && o) return X.remove(d, s.id, [o.id]);
  if (what === 11) return X.group(d, s.id, ids);
  if (what === 12) return X.ungroup(d, s.id, ids);
  if (what === 13 && ids.length) return X.stack(d, s.id, ids, pick(rnd, ['front', 'back', 'up', 'down']));
  if (what === 14) return X.insert(d, rnd(d.slides.length + 1), { ...X.newSlide(d, 'content'), id: 's' + id() });
  if (what === 15) return X.moveSlides(d, [s.id], rnd(d.slides.length + 1));
  if (what === 16 && d.slides.length > 1) return X.removeSlides(d, [s.id]);
  if (what === 17) return X.setTheme(d, { name: pick(rnd, Object.keys(T.THEMES)) });
  if (what === 18) return X.slideProps(d, [s.id], { skip: rnd(2) ? 1 : undefined, trans: pick(rnd, ['fade', 'push', 'move']) });
  if (what === 19 && o) return X.setSteps(d, s.id, (l) => [...l, { id: id(), a: { on: o.id, how: pick(rnd, ['appear', 'fade', 'move']) } }]);
  if (what === 20) return { ...d, footer: word(), numbers: 1 };
  if (what === 21 && o) return X.turnBy(d, s.id, [o.id], 15);
  return X.moveBy(d, s.id, ids, 5, 5);
}
export function tests(name) {
  let bad = 0; const out = [];
  const check = (what, ok, extra = '') => { if (!ok) bad++; if (!ok || out.length < 200) out.push(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(extra)?.slice(0, 700)}`); return ok; };
  return { check, say: (s) => out.push('     ' + s), get bad() { return bad; }, end: () => { console.log(`== ${name}: ${bad} bad\n${out.join('\n')}`); process.exit(bad ? 1 : 0); } };
}
