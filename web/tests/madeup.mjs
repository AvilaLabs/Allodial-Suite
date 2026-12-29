// The page without its server, with made-up files. Every one of them opens, and so does a new one of each kind.
import { readFileSync, writeFileSync } from 'node:fs';
import { live, R, sleep } from './live.mjs';
await live('madeup', 7427, async (w) => {
  const A = await w.browser(), a = await A.window(`file://${R}/web/index.html`);
  await w.until('it shows files', () => a.js(`document.querySelectorAll('.item').length>5`)); await a.shot('made-files');
  await a.js(`document.querySelector('aside .add').click()`); await sleep(300); await a.shot('made-add'); await a.key('Escape'); await sleep(200);
  const shut = () => a.js(`document.querySelector('dialog.viewer')?.leave(true)`), open = () => a.js(`(()=>{const b=document.querySelector('dialog.viewer .program');return !!b&&b.children.length>0&&b.innerText.trim().length>3&&!/can.t be (read|opened)|damaged/i.test(b.innerText)})()`);
  for (const k of JSON.parse(await a.js(`JSON.stringify(Object.keys(PROGRAMS).filter((k)=>PROGRAMS[k].new||PROGRAMS[k].one))`))) {
    w.check(`${k} has a sign`, await a.js(`!!signOf('${k}')?.querySelector('svg')`));
    const n = await a.js(`(()=>{const f=[...S.files.values()].find(f=>f.type==='${k}'&&!cur(f).gone);if(!f)return '';view(f);return cur(f).name})()`); w.check(`there is a made-up ${k}`, !!n);
    if (n) { await w.until(`${n} opens`, open, 6000); await sleep(400); await a.shot(`made-${k}`); await shut(); await sleep(250); }
    if (await a.js(`!PROGRAMS['${k}'].new`)) continue;
    await a.js(`newFile('${k}')`); await w.until(`a new ${k} opens`, open, 6000); await shut(); await sleep(250);
  }
  // Each program by itself, with nothing beside it but Drive's own scripts without app.js, and what parts.js says it needs.
  const base = [...readFileSync(`${R}/web/index.html`, 'utf8').matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]).filter((n) => n !== 'app.js');
  writeFileSync(`${w.dir}/plain.html`, `<!doctype html><meta charset="utf-8"><base href="file://${R}/web/"><link rel="stylesheet" href="device.css"><body>${base.map((n) => `<script src="${n}"></script>`).join('')}`);
  for (const app of JSON.parse(await a.js('JSON.stringify(Object.keys(PARTS))'))) {
    await a.c('Page.navigate', { url: `file://${w.dir}/plain.html` }); await sleep(600);
    const r = await a.js(`(async()=>{await loadApp('${app}');return [...coming.keys()].filter((k)=>k!=='${app}'&&!PARTS.${app}.needs?.includes(k)).join()+(Object.values(PROGRAMS).find((p)=>p.app==='${app}').of()?'':' it isn’t there')})()`);
    w.check(`${app} runs without the others`, r === '', r);
  }
});
