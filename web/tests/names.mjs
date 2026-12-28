// All programs share one page. If two of them use the same name for a style or a function, the later one wins and the other one breaks without an error.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..'), page = readFileSync(join(web, 'index.html'), 'utf8');
const has = new Map(), put = (name, who) => has.set(name, (has.get(name) || new Set()).add(who));
const owner = (path) => (path.includes('/') ? path.split('/')[0] : 'Drive');
for (const [, path] of page.matchAll(/<link[^>]+href="([^"]+\.css)"/g)) {
  const css = readFileSync(join(web, path), 'utf8').replace(/\/\*[^]*?\*\//g, '');
  for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) put(`@keyframes ${name}`, owner(path));
  // Only what a rule begins with, as `.a .b` belongs to whoever has `.a`.
  for (const [, all] of css.matchAll(/([^{}]+)\{/g)) for (const one of all.split(/,(?![^(]*\))/)) { const m = /^\s*\.([\w-]+)\s*(:|$)/.exec(one); if (m) put(`.${m[1]}`, owner(path)); }
}
for (const [, path] of page.matchAll(/<script src="([^"]+)"/g)) {
  const js = readFileSync(join(web, path), 'utf8');
  if (/^\(\(\) => \{/m.test(js)) continue; // what is in there stays in there
  for (const [, name] of js.matchAll(/^(?:async )?(?:function\*?|const|let|class) (\w+)/gm)) put(`${name}()`, path);
}
const twice = [...has].filter(([, who]) => who.size > 1).map(([name, who]) => `${name} in ${[...who].join(' and ')}`);
console.log(twice.length ? `BAD ${twice.length} names are there twice\n  ${twice.join('\n  ')}` : `ok, ${has.size} names and none twice`);
if (twice.length || has.size < 500) process.exitCode = 1;
