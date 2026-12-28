// What the tests without a browser share. The scripts are loaded like in a page, one after the other.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const HERE = dirname(fileURLToPath(import.meta.url)), PDF = join(HERE, '..');
export const list = readFileSync(join(PDF, 'worker.js'), 'utf8').match(/importScripts\(([^)]*)\)/)[1].match(/[\w./-]+\.js/g);
export const later = [...readFileSync(join(PDF, 'index.html'), 'utf8').matchAll(/src="([\w-]+\.js)"/g)].map((m) => m[1]);
for (const f of [...list, 'merge.js', 'take.js', 'sample.js']) if (existsSync(join(PDF, f))) vm.runInThisContext(readFileSync(join(PDF, f), 'utf8'), { filename: f });
export const Pdf = vm.runInThisContext('Pdf');

let bad = 0, good = 0;
export function check(name, ok, extra = '') { if (ok) { good++; if (process.env.ALL) console.log('ok  ', name); } else { bad++; console.log('BAD ', name, typeof extra === 'string' ? extra : JSON.stringify(extra)?.slice(0, 500)); } }
export const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
export function done() { if (tmp) rmSync(tmp, { recursive: true, force: true }); console.log(`${good} good, ${bad} bad`); process.exit(bad ? 1 : 0); }
export const seed = (s) => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 2 ** 32);

let tmp = null;
const dir = () => { if (!tmp) { const base = !process.env.TMPDIR && existsSync('/dev/shm') ? '/dev/shm/allodial-pdf' : join(tmpdir(), 'allodial-pdf'); mkdirSync(base, { recursive: true }); tmp = mkdtempSync(base + '/t-'); } return tmp; };
const has = (c) => { try { execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; } };
const latin = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
export const tools = {
  pdftoppm: has('pdftoppm'), pdftotext: has('pdftotext'), dir,
  /** A file of one page out of streams [dictionary, bytes], the first of which has the number 1. */
  pdf(streams, content, res = '', box = [0, 0, 612, 792], more = '') {
    const parts = [latin('%PDF-1.7\n')], at = [];
    let n = parts[0].length;
    const put = (...l) => { at.push(n); for (const x of l) { const b = typeof x === 'string' ? latin(x) : x; parts.push(b); n += b.length; } }, no = (i) => `${i} 0 obj\n`;
    streams.forEach(([d, b], i) => put(no(i + 1), typeof b === 'undefined' ? `${d}\nendobj\n` : `<<${d}/Length ${b.length}>>stream\n`, ...(typeof b === 'undefined' ? [] : [b, '\nendstream\nendobj\n'])));
    const c = streams.length + 1;
    put(no(c), `<</Length ${content.length}>>stream\n${content}\nendstream\nendobj\n`);
    put(no(c + 1), `<</Type/Page/Parent ${c + 2} 0 R/MediaBox[${box.join(' ')}]/Contents ${c} 0 R/Resources<<${res}>>${more}>>\nendobj\n`);
    put(no(c + 2), `<</Type/Pages/Kids[${c + 1} 0 R]/Count 1>>\nendobj\n`);
    put(no(c + 3), `<</Type/Catalog/Pages ${c + 2} 0 R>>\nendobj\n`);
    parts.push(latin(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${at.length + 1}/Root ${c + 3} 0 R>>\nstartxref\n${n}\n%%EOF\n`));
    return Pdf.join(parts);
  },
  /** Locked by libqpdf, or null if it isn't here: { r, user, owner, aes, packs, meta, may }. */
  locked(bytes, how) {
    const from = join(dir(), 'open-in.pdf'), to = join(dir(), 'locked-out.pdf'), x = (s = '') => Buffer.from(s, how.r > 4 ? 'utf8' : 'latin1').toString('hex'); writeFileSync(from, bytes);
    try { execFileSync('python3', [join(HERE, 'lock.py')], { input: JSON.stringify([{ ...how, from, to, user: x(how.user), owner: x(how.owner) }]), stdio: ['pipe', 'ignore', 'pipe'] }); return new Uint8Array(readFileSync(to)); } catch (e) { if (e.status === 3 || e.code === 'ENOENT') return null; throw e; }
  },
  convert: has('identify') && ((bytes) => { const f = join(dir(), 'a.jpg'); writeFileSync(f, bytes); try { return execFileSync('identify', ['-regard-warnings', f], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return ''; } }),
  gray(bytes, dpi, page = 1) { const f = join(dir(), 'a.pdf'); writeFileSync(f, bytes); const o = execFileSync('pdftoppm', ['-gray', '-r', String(dpi), '-f', String(page), '-l', String(page), '-cropbox', f], { maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'ignore'] }), m = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(o.subarray(0, 40).toString('latin1')); return { w: +m[1], h: +m[2], b: o.subarray(m[0].length) }; },
  color(bytes, dpi, page = 1) { const f = join(dir(), 'a.pdf'); writeFileSync(f, bytes); const o = execFileSync('pdftoppm', ['-r', String(dpi), '-f', String(page), '-l', String(page), '-cropbox', f], { maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'ignore'] }), m = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(o.subarray(0, 40).toString('latin1')); return { w: +m[1], h: +m[2], b: o.subarray(m[0].length) }; },
  words(bytes, page) { const f = join(dir(), 'a.pdf'); writeFileSync(f, bytes); return execFileSync('pdftotext', [...(page ? ['-f', String(page), '-l', String(page)] : []), '-layout', f, '-'], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); },
};
