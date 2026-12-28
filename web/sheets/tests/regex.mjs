// Our regular expressions against the browser's, on thousands of random patterns, and patterns that would take the browser forever.
// node web/sheets/tests/regex.mjs [how many]
import { S, random } from './random.mjs';
const N = +process.argv[2] || 20000; let bad = 0, wrong = 0, hits = 0;
const fail = (t) => { if (bad++ < 8) console.log('BAD ', t); };
const atom = (R, d) => { const k = R.int(d > 2 ? 9 : 12); return k < 5 ? R.of(['a', 'b', 'c', 'A', 'é', '1', ' ']) : k === 5 ? '.' : k === 6 ? R.of(['[ab]', '[^a]', '[a-c1]', '[\\d_]']) : k === 7 ? R.of(['\\d', '\\w', '\\s', '\\W']) : k === 8 ? R.of(['\\b', '^', '$', '\\B']) : k === 9 ? `(${tree(R, d + 1)})` : k === 10 ? `(?:${tree(R, d + 1)})` : `(${tree(R, d + 1)}|${tree(R, d + 1)})`; };
const tree = (R, d) => { let t = ''; for (let i = 1 + R.int(3); i > 0; i--) { const a = atom(R, d); t += a + (/^(\\[bB]|[\^$])$/.test(a) ? '' : R.of(['', '', '', '*', '+', '?', '{2}', '{1,2}', '*?', '+?', '??'])); } return t; };
/** The browser throws away a turn of a group that matched nothing and other programs keep it, so patterns with a repeated group aren't compared. */
const t0 = performance.now();
for (let seed = 1; seed <= N; seed++) {
  const R = random(seed), p = tree(R, 0), s = Array.from({ length: R.int(9) }, () => R.of(['a', 'b', 'c', 'A', 'B', '1', ' ', 'é', '_'])).join(''), any = R() < 0.3;
  let re; try { re = new RegExp(p, any ? 'gi' : 'g'); } catch { continue; }
  let own; try { own = S.regex(p, any); } catch (e) { fail(`${p} is refused: ${e.message}`); continue; }
  if (/\\[bBwW]/.test(p) && s.includes('é')) continue; // é is a letter here
  const a = s.match(re), l = own.all(s).map((m) => s.slice(m[0], m[1]));
  if (JSON.stringify(a || []) !== JSON.stringify(l) && !/\)[*+{?]/.test(p)) fail(`/${p}/ on ${JSON.stringify(s)}: ${JSON.stringify(l)} and not ${JSON.stringify(a)}`);
  if (!/\)[*+{?]/.test(p)) { const x = new RegExp(p, any ? 'i' : '').exec(s), y = own.find(s); if (x && y) { hits++; const g = Array.from({ length: own.groups + 1 }, (_, i) => (y[i * 2] < 0 ? undefined : s.slice(y[i * 2], y[i * 2 + 1]))); if (JSON.stringify([...x]) !== JSON.stringify(g)) fail(`the groups of /${p}/ on ${JSON.stringify(s)}: ${JSON.stringify(g)} and not ${JSON.stringify([...x])}`); } }
}
for (const p of ['(a+)+b', '(a|a)*b', '(a*)*b', '.*.*.*.*x', '(.*)*(.*)*y', 'a{0,900}b']) { const t = performance.now(); S.regex(p).test('a'.repeat(5000)); const ms = performance.now() - t; if (ms > 3000) fail(`/${p}/ took ${Math.round(ms)} ms`); }
const b = S.Book.open(S.blank()), s = b.sheets[0], v = (f) => { b.apply([{ t: 'cell', s: s.id, r: 0, c: 0, e: S.encode(b.parse(f, s, 0, 0), s.id, 0, 0, b.places) }]); b.run(); const x = b.read(s, 0, 0), c = s.cell(0, 0); return c.arr ? c.arr.d : S.isErr(x) ? x.code : x; };
for (const [f, want] of [['REGEXTEST("ab12","[0-9]+")', true], ['REGEXTEST("AB","b")', false], ['REGEXTEST("AB","b",1)', true], ['REGEXEXTRACT("Order 4711 of 12","\\d+")', '4711'], ['REGEXEXTRACT("4711 and 12","\\d+",1)', ['4711', '12']], ['REGEXEXTRACT("ana@mail.org","(\\w+)@(\\w+)",2)', ['ana', 'mail']], ['REGEXEXTRACT("x","\\d")', '#N/A'], ['REGEXREPLACE("2026-12-28","(\\d+)-(\\d+)-(\\d+)","$3.$2.$1")', '28.12.2026'], ['REGEXREPLACE("a a a","a","b",2)', 'a b a'], ['REGEXREPLACE("a a a","a","b",-1)', 'a a b'], ['REGEXTEST("a","(a")', '#VALUE!'], ['REGEXREPLACE("cost","^","$$")', '$cost'], ['REGEXTEST("aa","(a)\\1")', '#VALUE!']]) { const got = v(f); if (JSON.stringify(got) !== JSON.stringify(want)) { wrong++; console.log(`BAD  ${f} is ${JSON.stringify(got)} and not ${JSON.stringify(want)}`); } }
console.log(`${bad + wrong ? 'BAD ' : 'ok  '} ${N} random patterns, ${hits} with their groups compared, ${bad + wrong} wrong, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad + wrong ? 1 : 0);
