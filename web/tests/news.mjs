// The worker only tells its windows which files are different. Every window must have the same as the engine all the same, also after a
// second window and a second computer changed the same folder, and after going back to an older state: node web/tests/news.mjs
import { live, sleep } from './live.mjs';
await live('news', 7713, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready(); const a2 = await A.window(); await a2.ready(); const B = await w.browser(), b = await B.window(); await b.ready();
  const { check } = w, id = (n) => `[...S.files.values()].find((f)=>cur(f).name==='${n}')`;
  /** Each file as the engine has it, and as a window shows it. */
  const engine = (X) => X.inWorker(`(()=>{const v=told('view'),n=(l)=>l.map(([t,,act,name,parent,gone,ver,size])=>[t,act,name,parent,gone,ver,size]);return JSON.stringify(v.files.map((f)=>[f.id,f.head,f.apart,f.moving,f.clash,n(f.life)]).sort())})()`);
  const page = (p) => p.js(`JSON.stringify([...S.files.values()].map((f)=>[f.id,f.head,f.apart,f.sync.state!=='safe',f.clash?f.clash.file.id:null,f.v.map((v)=>[v.t,v.act,v.name,v.parent,v.gone,v.ver,v.size])]).sort())`);
  const same = async (what, more = async () => true) => {
    let last; const all = async () => { const [x, y] = [await engine(A), await engine(B)], l = [await page(a), await page(a2), await page(b)]; last = [x, ...l]; return x === y && l.every((s) => s === x) && await more(); };
    await w.until(`${what}: all three windows and both engines have the same`, all, 40000); if (!(await all())) check(what, false, last.map((s) => s.slice(0, 200)));
  };
  await a.add(Array.from({ length: 60 }, (_, i) => [`file ${i}.txt`, `words ${i}`])); await a.safe(60000); await a.js(`{add('folder','One',undefined,0);add('folder','Two',undefined,0);render()}`); await a.safe(); await same('many new files');
  const few = await A.inWorker(`(()=>{const before=known;const v=news();return [v.files.length,v.gone.length,known.size===before.size]})()`); check('without a change nothing is told', few?.[0] === 0 && few?.[1] === 0 && few?.[2], few);
  await a2.js(`{const f=${id('file 3.txt')};change([[f,{name:'three.txt'}]],'renamed');render()}`); await same('a second window renames one', () => a.js(`!!${id('three.txt')}`));
  await b.js(`moveTo([${id('file 4.txt')}.id,${id('file 5.txt')}.id],${id('One')}.id)`); await same('a second computer moves two', () => a2.js(`cur(${id('file 5.txt')}).parent===${id('One')}.id`));
  await Promise.all([a.js(`moveTo([${id('file 7.txt')}.id],${id('One')}.id)`), b.js(`moveTo([${id('file 7.txt')}.id],${id('Two')}.id)`), a2.js(`remove([${id('file 8.txt')}.id])`), b.js(`{change([[${id('file 8.txt')},{name:'eight.txt'}]],'renamed');render()}`)]); await same('both change the same ones at once');
  const t = await a.js('Date.now()'); await sleep(1200);
  await a.js(`remove([...S.files.values()].filter((f)=>/^file [12]\\d\\./.test(cur(f).name)).map((f)=>f.id))`); await b.js(`{change([[${id('One')},{name:'Uno'}]],'renamed');change([[${id('three.txt')},{body:real.withText('other words'),size:11,ver:null,on:${id('three.txt')}.head}]],'edited');render()}`);
  await same('twenty are deleted and one is written', () => a2.js(`!!${id('Uno')}&&cur(${id('three.txt')}).size===11`));
  await a2.js(`undoable(backTo(${t}),'put back','back')`); await same('a window puts everything back', () => b.js(`!!${id('One')}&&!cur(${id('file 12.txt')}).gone&&cur(${id('three.txt')}).size!==11`));
  w.check('with the words from then', await b.js(`real.blob(cur(${id('three.txt')})).then((x)=>x.text())`) === 'words 3');
  // Both write the same file without hearing of each other, so it has two versions until somebody chooses.
  const write = (p, s) => p.js(`{const f=${id('file 20.txt')};change([[f,{body:real.withText('${s}'),size:${s.length},ver:null,on:f.head}]],'edited');render()}`);
  await Promise.all([write(a, 'from here'), write(b, 'from there, longer')]); await same('two versions of one file', () => a2.js(`[...S.files.values()].filter((f)=>f.clash).length===1`));
  await b.js(`remove([...S.files.values()].filter((f)=>f.side).map((f)=>f.id))`).catch(() => {}); await same('and one again');
  // A window that comes in later, and one that was asleep, get everything.
  const late = await A.window(); await late.ready(); await w.until('a new window has all of it', async () => (await page(late)) === (await engine(A)));
  await a2.js(`dispatchEvent(new PageTransitionEvent('pagehide'))`); await a.js(`{change([[${id('file 30.txt')},{name:'while asleep.txt'}]],'renamed');render()}`); await sleep(2500); check('a window that is away hears nothing', await a2.js(`!${id('while asleep.txt')}`));
  await a2.js(`dispatchEvent(new PageTransitionEvent('pageshow'))`); await same('it is back and knows everything', () => a2.js(`!!${id('while asleep.txt')}`));
  await a.js(`remove([${id('file 31.txt')}.id])`); await a.safe(); await a.js(`real.letGo([${id('file 31.txt')}.id],true).then(()=>1)`); await same('after removing one for good', () => a2.js(`!${id('file 31.txt')}`));
});
