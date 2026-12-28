// All tests, two at a time. node web/photos/tests/run.mjs
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), list = readdirSync(here).filter((f) => f.endsWith('.mjs') && !['run.mjs', 'load.mjs', 'live.mjs', 'boxes.mjs'].includes(f)).sort();
let bad = 0;
const next = async () => { for (let f; (f = list.shift()); ) await new Promise((done) => { const p = spawn(process.execPath, [join(here, f)]); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (c) => { if (c) bad++; console.log(`${c ? 'BAD ' : 'ok  '} ${f}\n${out.replace(/^/gm, '     ').trimEnd()}`); done(); }); }); };
await Promise.all([next(), next()]);
process.exit(bad ? 1 : 0);
