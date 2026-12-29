// What the host is asked for when a page opens. It must not learn from it which program somebody uses, whatever is opened and when.
import { createServer, connect } from 'node:net';
import { live, sleep } from './live.mjs';

const PORT = +process.env.LIVE_PORT || 7717, BETWEEN = PORT + 1;
await live('asks', PORT, async (w) => {
  // It stands between the browser and the host and writes down every request, in the order in which they come.
  let asked = [];
  const between = createServer((a) => {
    const b = connect(PORT, '127.0.0.1');
    a.on('data', (d) => { for (const [, path] of d.toString('latin1').matchAll(/(?:^|\r\n)GET (\S+) HTTP\/1\.1\r\n/g)) asked.push(path.replace(/version-\w+\//, '')); });
    a.pipe(b); b.pipe(a); for (const s of [a, b]) s.on('error', () => { a.destroy(); b.destroy(); });
  });
  await new Promise((ok) => between.listen(BETWEEN, '127.0.0.1', ok));
  const b = await w.browser(), t = await b.window(`http://127.0.0.1:${BETWEEN}/`); await t.ready();
  await t.js(`{add('text','hello.txt',real.withText('hello'),5);newFile('sheet')}`); await sleep(1500); await t.js(`document.querySelector('dialog.viewer').leave();0`); await t.safe();
  let first, order;
  for (const kind of [null, 'pdf', 'photos', null]) {
    const s = await t.c('Page.addScriptToEvaluateOnNewDocument', { source: `window.R0={};(function f(){try{if(real&&S){const k=${JSON.stringify(kind)};if(k)loaded(k).then(()=>{R0.here=[...coming.keys()]},(e)=>{R0.bad=e.message});return}}catch{}requestAnimationFrame(f)})()` });
    await t.c('Page.navigate', { url: 'about:blank' }); await sleep(300); asked = []; await t.load();
    await w.until('all programs are there', () => t.js(`Object.keys(PARTS).every((a)=>document.querySelectorAll('script[src*="/'+a+'/"]').length===PARTS[a].parts.split(' ').length)`)); await sleep(500);
    const parts = asked.filter((p) => /^\/[a-z]+\//.test(p) && !/^\/(font|icon)\//.test(p)), R = await t.js("window.R0"); first ??= parts;
    if (!kind) w.check('each part is asked for once', parts.length > 150 && new Set(parts).size === parts.length, parts.length);
    // The first one in the table may have begun already.
    else { const n = R.here?.indexOf(await t.js(`PROGRAMS.${kind}.app`)); w.check(`${kind} runs before the others`, n >= 0 && n < 2 && !R.bad, R); }
    w.check(`${kind || 'nothing'} is opened, and the host is asked for the same`, [...parts].sort().join() === [...first].sort().join(), parts.filter((p) => !first.includes(p)));
    // Two of them can overtake each other on the way, as there are several connections. The browser has to begin them in the same order.
    const begun = await t.js(`performance.getEntriesByType('resource').map((e)=>new URL(e.name).pathname).filter((p)=>p.startsWith('/version-')).join()`); order ??= begun;
    w.check('and in the same order', begun === order && begun.split(',').length > 150);
    await t.c('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier });
  }
  between.close();
});
