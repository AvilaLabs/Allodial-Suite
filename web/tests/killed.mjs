import { live, sleep, textOf } from './live.mjs';
// Kills the browser at odd moments and opens it again with the same profile.
await live('killed', 7405, async (w) => {
  let A = await w.browser(), a = await A.window(); await a.ready();
  const B = await w.browser(), b = await B.window(); await b.ready();
  const safe = []; w.quiet = /./;
  for (let i = 0; i < 7; i++) {
    await a.add([[`f${i}.txt`, `text ${i}`]]);
    await sleep([30, 150, 300, 700, 1000, 1500, 2600][i]);
    const there = await a.js(`[...S.files.values()].filter(f=>!f.waiting).map(f=>cur(f).name)`); // what was written down
    safe.push(...there);
    await A.quit(); await sleep(150);
    A = await w.browser(A.prof); a = await A.window(); await a.ready();
    const now = await a.names();
    w.check(`round ${i}: what was stored is still there`, there.every((n) => now.includes(n)), [there, now]);
  }
  await a.add([['last.txt', 'end']]); await a.safe(15000);
  const all = [...new Set([...safe, 'last.txt'])];
  await w.until('the other browser has all of it', async () => { const n = await b.names(); return all.every((x) => n.includes(x)); }, 15000);
  w.check('both show the same', (await a.names()).join() === (await b.names()).join(), [await a.names(), await b.names()]);
  for (const n of await b.names()) w.check(n + ' opens', (await textOf(b, n)) === (n === 'last.txt' ? 'end' : 'text ' + n[1]));
  const c = await a.js(`S.computers.map(c=>c.id+' '+c.name+(c.here?' here':''))`); console.log('computers', c); w.check('few numbers were used up', c.length <= 3, c);
  await a.shot('live-computers'); 
});
