// All tests, those in a browser one after the other and the others beside them. node web/calendar/tests/run.mjs
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), all = readdirSync(here).filter((f) => f.endsWith('.mjs') && !['run.mjs', 'live.mjs', 'base.mjs', 'files.mjs', 'look.mjs'].includes(f)).sort(), seen = (f) => readFileSync(join(here, f), 'utf8').includes("from './live.mjs'");
let bad = 0;
const next = async (list) => { for (const f of list) await new Promise((done) => { const from = Date.now(), p = spawn(process.execPath, [join(here, f)]); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (c) => { if (c) bad++; const lines = c ? out.trimEnd() : out.trimEnd().split('\n').filter((l) => !l.startsWith('ok')).join('\n'); console.log(`${c ? 'BAD ' : 'ok  '} ${f}, ${((Date.now() - from) / 1000).toFixed(0)} s\n${lines.replace(/^/gm, '     ')}`); done(); }); }); };
await Promise.all([next(all.filter(seen)), next(all.filter((f) => !seen(f)))]);
process.exit(bad ? 1 : 0);
