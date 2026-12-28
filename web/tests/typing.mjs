// Two people type in one document at the same time, for as long as it takes to meet in every way. No word may be missing or
// there twice.    ROUNDS=14 PORT=7551 node web/tests/typing.mjs
import { live, sleep, F } from './live.mjs';
const port = +process.env.PORT || 7431;
const words = (p, n) => p.js(`(async()=>{const f=${F(n)};return programOf(f).text(await bytesOf(f,cur(f)))})()`);
const screen = (p) => p.js(`$('dialog.viewer .docs-edit')?.textContent`);
const open = async (p, n) => { await p.click(p.item(n), { times: 2, wait: 300 }); };
await live('typing', port, async (w) => {
  w.quiet = /dialog: beforeunload/;
  const A = await w.browser(), B = await w.browser(), a = await A.window(), b = await B.window();
  await a.ready(); await b.ready();
  await a.click(a.text('Add')); await a.click(a.text('New document', '.popup, .menu'));
  await w.until('a new document opens', () => a.js(`!!$('dialog.viewer .docs-edit')`));
  await sleep(500); await a.click('.docs-edit'); await a.type('The hedge is ours.');
  await w.until('it comes to the other browser', async () => (await b.names()).includes('Untitled.aldoc') && (await words(b, 'Untitled.aldoc')).includes('hedge'), 60000);
  await open(b, 'Untitled.aldoc'); await w.until('it opens there', async () => (await screen(b))?.includes('The hedge is ours.'));
  await sleep(300); await b.click('.docs-edit');
  for (let round = 0; round < +(process.env.ROUNDS || 4); round++) {
    const x = String.fromCharCode(65 + round), n = 8, all = [...Array(n).keys()].flatMap((i) => [`a${x}${i}`, `b${x}${i}`]);
    for (let i = 0; i < n; i++) { await Promise.all([a.type(` a${x}${i}`), b.type(` b${x}${i}`)]); await sleep([700, 300, 1100, 100][(i + round) % 4]); }
    const good = await w.until(`round ${x}: both see all of it`, async () => { const s = [await screen(a), await screen(b)]; return s.every((t) => all.every((y) => t.includes(y))) && s[0] === s[1]; }, 60000);
    const t = await screen(a), twice = all.filter((y) => t.split(y).length !== 2);
    w.check('nothing twice', good && !twice.length, twice.join());
    if (!good || twice.length) {
      for (const p of [a, b]) console.log(await p.js(`(async()=>{const f=${F('Untitled.aldoc')},o=[$('dialog.viewer .docs-edit').textContent];for(const v of f.v.slice(-${n * 3})){try{const by=await bytesOf(f,v),t=new TextDecoder().decode(by),m=t.match(/"seen":(\\{[^}]*\\})/);o.push([new Date(v.t).toISOString().slice(17,23),v.by,v.act,(v.ver||'').slice(0,6),m&&m[1],programOf(f).text(by).slice(18)].join(' | '))}catch(e){o.push(String(e))}}return o.join('\\n')})()`), '\n');
      break;
    }
  }
});
