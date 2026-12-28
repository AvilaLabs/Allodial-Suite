// All tests, two at a time. node web/pdf/tests/run.mjs
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), list = readdirSync(here).filter((f) => f.endsWith('.mjs') && !['run.mjs', 'lib.mjs', 'live.mjs', 'tools.mjs', 'corpus.mjs'].includes(f)).sort();
let bad = 0;
const next = async () => { for (let f; (f = list.shift()); ) await new Promise((done) => { const t = Date.now(), p = spawn(process.execPath, [join(here, f)]); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (c) => { if (c) bad++; const l = out.trimEnd().split('\n'); console.log(`${c ? 'BAD ' : 'ok  '} ${f} (${((Date.now() - t) / 1000).toFixed(0)} s)\n${(c ? l : l.filter((x) => !/^ok /.test(x)).slice(-4)).map((x) => '     ' + x).join('\n')}`); done(); }); }); };
await Promise.all([next(), next()]);
process.exit(bad ? 1 : 0);
