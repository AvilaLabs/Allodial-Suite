// Runs all tests, two at a time. `node run.mjs` or `node run.mjs format show` for some of them.
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = dirname(fileURLToPath(import.meta.url)), picked = process.argv.slice(2);
const ALL = [['together.mjs'], ['office.mjs'], ['stage.mjs'], ['save.mjs'], ['show.mjs'], ['notes.mjs'], ['text.mjs'], ['deck.mjs'], ['phone.mjs'], ['webkit.py'], ['format.mjs']].filter(([f]) => !picked.length || picked.includes(f.split('.')[0]));
let bad = 0;
async function worker() {
  for (let t; (t = ALL.shift());) {
    const began = Date.now(), p = spawn(t[0].endsWith('.py') ? 'python3' : process.execPath, [join(at, t[0])], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    const code = await new Promise((r) => p.on('close', r));
    if (code) bad++;
    console.log(`${code ? 'BAD ' : 'ok  '} ${t[0]} in ${Math.round((Date.now() - began) / 1000)} s${code ? '\n' + out.split('\n').filter((l) => !l.startsWith('ok')).join('\n') : ''}`);
  }
}
await Promise.all(Array.from({ length: Math.min(2, cpus().length) }, worker));
process.exit(bad ? 1 : 0);
