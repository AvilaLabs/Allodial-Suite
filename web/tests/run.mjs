// node web/tests/run.mjs [names]    all of them if none is given, a few at a time
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const all = readdirSync(here).filter((f) => f.endsWith('.mjs') && !['live.mjs', 'app-door.mjs', 'keyapp.mjs', 'standin.mjs', 'signing.mjs', 'filmed.mjs', 'speed.mjs', 'speed-files.mjs', 'stuck.mjs', 'run.mjs'].includes(f)).map((f) => f.slice(0, -4));
const want = process.argv.slice(2).length ? process.argv.slice(2) : all, loud = !!process.env.LOUD;
let failed = 0;
const one = (name) => new Promise((done) => {
  const p = spawn(process.execPath, [join(here, name + '.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] }), t = Date.now();
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('exit', (code) => {
    if (code) failed++;
    console.log(`${code ? 'FAILED' : 'ok    '} ${name}, ${((Date.now() - t) / 1000).toFixed(0)} s`);
    if (code || loud) console.log(out);
    done();
  });
});
const queue = [...want];
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()); }));
process.exit(failed ? 1 : 0);
