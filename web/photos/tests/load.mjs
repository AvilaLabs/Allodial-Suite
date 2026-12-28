// Everything that doesn't need a page, for Node.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
const need = createRequire(import.meta.url), at = (f) => fileURLToPath(new URL(`../${f}`, import.meta.url));
for (const f of ['format.js', 'merge.js', 'book.js', 'read.js', 'dates.js', 'towns.js', 'learnt.js', 'find.js', 'write.js', 'edit.js', 'layout.js', 'given.js', 'plan.js', 'unzip.js', 'takeout.js']) if (existsSync(at(f))) need(at(f));
export const P = globalThis.Photos, F = P.format;
export const text = (b) => new TextDecoder().decode(b), bytes = (s) => new TextEncoder().encode(s), J = JSON.stringify;
export function tests(name) {
  const out = [], t0 = performance.now(); let bad = 0, n = 0;
  const t = {
    check(what, ok, more = '') { n++; if (!ok && bad++ < 8) out.push(`BAD  ${what} ${typeof more === 'string' ? more.slice(0, 500) : J(more)?.slice(0, 500)}`); },
    same(what, got, want) { const [a, b] = [J(got) ?? 'undefined', J(want) ?? 'undefined']; let i = 0; while (i < a.length && a[i] === b[i]) i++; t.check(what, a === b, `is …${a.slice(Math.max(0, i - 60), i + 120)}… and should be …${b.slice(Math.max(0, i - 60), i + 120)}…`); },
    fails: (what, f, like = /./) => { try { f(); t.check(what, false, 'nothing went wrong'); } catch (e) { t.check(what, like.test(e.message) && e.constructor === Error, e.stack); } },
    async failsLater(what, f, like = /./) { try { await f(); t.check(what, false, 'nothing went wrong'); } catch (e) { t.check(what, like.test(e.message) && e.constructor === Error, e.stack); } },
    say: (s) => out.push(`     ${s}`),
    end() { console.log(`${bad ? 'BAD ' : 'ok  '} ${name}: ${n} checks, ${bad} wrong, ${((performance.now() - t0) / 1000).toFixed(1)} s${out.length ? '\n' + out.join('\n') : ''}`); process.exit(bad ? 1 : 0); },
  };
  return t;
}
export function random(seed) { let s = Math.imul(seed + 77, 2654435761) >>> 0; const r = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 2 ** 32); return { r, int: (n) => Math.floor(r() * n), of: (l) => l[Math.floor(r() * l.length)], yes: (p) => r() < p }; }
