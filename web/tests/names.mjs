// All programs share one page. If two of them use the same name for a style or a function, the later one wins and the other one breaks without an error.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..'), page = readFileSync(join(web, 'index.html'), 'utf8');
// The page has Drive, and the programs come when somebody uses them.
const PARTS = Object.entries(new Function(readFileSync(join(web, 'parts.js'), 'utf8') + ';return PARTS')());
const styles = [...page.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((m) => m[1]).concat(PARTS.map(([app]) => `${app}/${app}.css`));
const scripts = [...page.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]).concat(PARTS.flatMap(([app, p]) => p.parts.split(' ').map((n) => `${app}/${n}.js`)));
const has = new Map(), put = (name, who) => has.set(name, (has.get(name) || new Set()).add(who));
const owner = (path) => (path.includes('/') ? path.split('/')[0] : 'Drive');
for (const path of styles) {
  const css = readFileSync(join(web, path), 'utf8').replace(/\/\*[^]*?\*\//g, '');
  for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) put(`@keyframes ${name}`, owner(path));
  // Only what a rule begins with, as `.a .b` belongs to whoever has `.a`.
  for (const [, all] of css.matchAll(/([^{}]+)\{/g)) for (const one of all.split(/,(?![^(]*\))/)) { const m = /^\s*\.([\w-]+)\s*(:|$)/.exec(one); if (m) put(`.${m[1]}`, owner(path)); }
}
for (const path of scripts) {
  const js = readFileSync(join(web, path), 'utf8');
  if (/^\(\(\) => \{/m.test(js)) continue; // what is in there stays in there
  for (const [, name] of js.matchAll(/^(?:async )?(?:function\*?|const|let|class) (\w+)/gm)) put(`${name}()`, path);
}
// A name of one or two letters is sure to be used by somebody else as well, so it needs the program's own beside it.
// What a program begins all its names with is fine.
const short = [...has.keys()].filter((name) => /^\.\w{1,2}$/.test(name) && ![...has.get(name)].includes('Drive') && ![...has.keys()].some((o) => o.startsWith(name + '-')));
const twice = [...has].filter(([, who]) => who.size > 1).map(([name, who]) => `${name} in ${[...who].join(' and ')}`);
console.log(twice.length ? `BAD ${twice.length} names are there twice\n  ${twice.join('\n  ')}` : `ok, ${has.size} names and none twice`);
if (short.length) console.log(`BAD too short to stand alone: ${short.join(' ')}`);
if (twice.length || short.length || has.size < 500) process.exitCode = 1;
