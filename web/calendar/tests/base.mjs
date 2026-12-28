// What the tests without a browser share. The scripts are loaded the way a page does it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-GB' }, configurable: true });
const here = dirname(fileURLToPath(import.meta.url));
export const WEB = join(here, '../..');
for (const f of ['zip.js', 'calendar/time.js', 'calendar/repeat.js', 'calendar/file.js', 'calendar/ics.js', 'calendar/post.js', 'calendar/words.js', 'calendar/book.js'])
  try { vm.runInThisContext(readFileSync(join(WEB, f), 'utf8') + (f === 'zip.js' ? '\nglobalThis.Zip = Zip;' : ''), { filename: f }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
export const C = globalThis.Calendar;

let bad = 0, good = 0;
export const check = (name, ok, extra) => { if (ok) good++; else { bad++; if (bad < 25) console.log('BAD ', name, extra === undefined ? '' : JSON.stringify(extra)?.slice(0, 700)); } };
export const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
export const done = (name) => { console.log(`${name}: ${good} right, ${bad} wrong`); process.exit(bad ? 1 : 0); };
/** Numbers that look random and are the same each time. */
export function dice(seed) { let s = seed * 2654435761 >>> 0; const f = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 2 ** 32); f.to = (n) => Math.floor(f() * n); f.of = (l) => l[f.to(l.length)]; return f; }
