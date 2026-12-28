// The file: what is written is read again as the same, damage gives a message, and what a newer version adds is kept.
//   node web/slides/tests/format.mjs
import { S, F, X, T, deck, edit, chance, same, tests, PNG } from './made.mjs';
const { check, end } = tests('format'), rnd = chance(7), enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b), fails = (b) => { try { F.read(b); return ''; } catch (e) { return e.message; } };
check('two new files are the same', same(S.blank(), S.blank()) && F.read(S.blank()).slides.length === 1);
check('an empty file is a new one', same(F.write(F.read(new Uint8Array())), S.blank()));
let broken = 0;
for (let i = 0; i < 400; i++) { let d = deck(rnd, 1 + rnd(4)); for (let k = 0; k < 12; k++) d = edit(rnd, d, () => 'word' + k); const a = F.write(d), b = F.write(F.read(a)); if (!same(a, b)) { broken++; if (broken === 1) { const [p, q] = [dec(a).split('\n'), dec(b).split('\n')], n = p.findIndex((l, j) => l !== q[j]); console.log(p[n], '\n', q[n]); } } }
check('writing and reading gives the same bytes', !broken, broken);
const d = deck(rnd, 3), bytes = F.write(d);
let crash = 0, read = 0;
for (let i = 0; i < 3000; i++) {
  const b = bytes.slice(0, rnd(4) ? bytes.length : rnd(bytes.length));
  for (let k = 0; k <= rnd(4); k++) if (b.length) b[rnd(b.length)] = rnd(3) ? 32 + rnd(95) : rnd(256);
  try { const x = F.read(b); read++; F.write(x); S.preview(b); S.text(b); for (const s of x.slides) for (const o of s.objects) T.boxOf(x, s, o); } catch (e) { if (e instanceof TypeError || e instanceof RangeError || !e.message) { crash++; if (crash === 1) console.log(e.stack); } }
}
check(`damaged files give a message and no crash (${read} of 3000 could still be read)`, !crash, crash);
check('another kind of file', /isn’t a presentation/.test(fails(enc('{"aldoc":1}\n\n'))) && /isn’t a presentation/.test(fails(enc('PK'))));
check('a newer version', /newer/.test(fails(enc('{"alslides":99}\n\n'))), fails(enc('{"alslides":99}\n\n')));
check('something nested very deep', !!fails(enc('{"alslides":1}\n' + '['.repeat(5000) + ']'.repeat(5000) + '\n\n')));
// What a newer version adds is kept, and what is wrong is not taken over
const more = enc('{"alslides":1,"size":[960,540],"theme":{"name":"plain"},"sound":"x","pics":[]}\n{"chart":"c1","rows":[1,2]}\n{"id":"s1","layout":"blank","mood":"blue","objects":[{"id":"a","kind":"shape","box":[0,0,10,10],"form":"rect","fill":"javascript:x","glow":3,"link":"javascript:alert(1)","text":[]},{"id":"b","kind":"hologram","box":[1,2,3,4],"depth":9}]}\n\n'), m = F.read(more), out = dec(F.write(m));
check('unknown things are kept', ['"sound":"x"', '"chart":"c1"', '"mood":"blue"', '"glow":3', '"kind":"hologram"', '"depth":9'].every((s) => out.includes(s)), out);
check('and wrong ones are not', !out.includes('javascript'), out);
check('unknown things survive moving', dec(F.write(X.moveBy(m, 's1', ['a', 'b'], 5, 5))).includes('"depth":9'));
check('two things with one name', (() => { const x = F.read(enc('{"alslides":1}\n{"id":"s","layout":"blank","objects":[{"id":"a","kind":"text","box":[0,0,9,9]},{"id":"a","kind":"text","box":[0,0,9,9]}]}\n{"id":"s","layout":"blank","objects":[]}\n\n')); return new Set(x.slides.map((s) => s.id)).size === 2 && new Set(x.slides[0].objects.map((o) => o.id)).size === 2; })());
check('a name that JavaScript uses itself', !fails(enc('{"alslides":1}\n{"id":"valueOf","layout":"constructor","objects":[{"id":"constructor","kind":"text","role":"toString"}]}\n\n')) && ({}).polluted === undefined);
check('numbers that are none', (() => { const x = F.read(enc('{"alslides":1,"size":[1e99,-5]}\n{"id":"s","layout":"blank","objects":[{"id":"a","kind":"shape","box":[1e300,null,-5,"x"],"turn":1e99,"thick":-3}]}\n\n')); return x.size[0] <= 5000 && x.slides[0].objects.every((o) => !o.box || o.box.every(Number.isFinite)); })());
const p = S.preview(S.sample()); check('the preview', p.title === 'A garden for the courtyard' && p.paras.length > 3, p);
check('all words, with the notes', /rootstock/.test(S.text(S.sample())));
check('pictures', (() => { const x = F.read(F.write(d)), u = F.used(x).pics; return u.every((k) => same(x.pics.get(k).bytes, PNG)); })());
const o = F.write(S.outline('# One\n\nUnder it\n\n## Two\n\n- a\n  - b\n\n## Three\n\n1. x\n')); check('an outline in Markdown', F.read(o).slides.length === 3 && /Two/.test(S.text(o)), S.text(o));
end();
