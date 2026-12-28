// Writes the signs of icons.js as files, for the pages the programs have of their own.   node web/icons.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APPS = createRequire(import.meta.url)('./icons.js'), to = join(dirname(fileURLToPath(import.meta.url)), 'icon');
mkdirSync(to, { recursive: true });
for (const [k, { file }] of Object.entries(APPS)) writeFileSync(join(to, `${k}.svg`), file);
