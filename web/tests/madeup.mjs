// The page without its server, with made-up files. Every one of them opens, and so does a new one of each kind.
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
});
