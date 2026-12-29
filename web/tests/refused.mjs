// The host refuses the first save of a new file. What is written after that must not be lost, and trying again sends the newest.
import { live, sleep } from './live.mjs';
await live('refused', 7429, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  const refuse = (on) => A.inWorker(on ? `self.was??=post,post=async()=>{throw new Refused('There is no room.')},1` : `post=self.was,1`);
  const f = (n) => `[...S.files.values()].find((f)=>cur(f).name.startsWith('${n}'))`, stuck = (n) => a.js(`${f(n)}?.sync.state==='stuck'`), shut = () => a.js(`document.querySelector('dialog.viewer')?.leave(true)`);
  const save = (n, x) => a.js(`(async()=>{const p=document.querySelector('dialog.viewer .program')?1:0;const g=${f(n)},b=new TextEncoder().encode(${JSON.stringify(x)});try{await window.file.save(b);return 'saved'}catch(e){return e.message}})()`);
  const has = (p, n) => p.js(`(async()=>{const g=${f(n)};return g&&cur(g).ver&&g.sync.state==='safe'?new TextDecoder().decode(await bytesOf(g,cur(g))):''})()`);
  // The real programs save through this, so the test does as well.
  const start = (n) => a.js(`(async()=>{const g=${f(n)},P=programOf(g),o=P.open;window.file=null;P.open=(el,file)=>{window.file=file;return {changed(){},async save(){},async close(){},unsaved:false}};window.run=runProgram(g,cur(g),()=>{});while(!window.file)await new Promise((r)=>setTimeout(r,5));P.open=o})()`);
  const make = (n) => a.js(`(putBeside('note','${n}.alnotes',Notes.blank(),null),1)`);

  w.check('it can refuse', await refuse(true)); await make('One'); await w.until('the new file is stuck', () => stuck('One')); await start('One');
  const said = await save('One', 'first words'); w.check('the program hears that it wasn’t saved', said !== 'saved', said);
  w.check('the file is still there and says so', await stuck('One'));
  await a.js(`change([[${f('One')},{name:'One more.alnotes'}]],'renamed'),1`); await sleep(300);
  await refuse(false); await a.js(`${f('One')}.sync.again()`); await w.until('trying again sends the newest words and the new name', async () => (await has(a, 'One more')) === 'first words');
  w.check('and then saving goes on', (await save('One', 'second words')) === 'saved'); await w.until('with one version after the other', async () => (await has(a, 'One')) === 'second words' && await a.js(`!${f('One')}.clash&&!${f('One')}.apart`));

  // Without pressing anything: the program tries again by itself.
  await refuse(true); await make('Two'); await start('Two'); await save('Two', 'lost?'); await refuse(false); w.check('the next save of the program brings the file as well', (await save('Two', 'not lost')) === 'saved'); await w.until('whole', async () => (await has(a, 'Two')) === 'not lost');

  // Three at a time. One is thrown away and one is changed before the others are tried again.
  await refuse(true); await a.js(`addReal(['x','y','z'].map((n)=>new File(['old '+n],n+'.txt')))`); await w.until('three are stuck', async () => (await Promise.all(['x', 'y', 'z'].map(stuck))).every(Boolean));
  await a.js(`change([[${f('x')},{gone:true}]],'deleted'),1`); await refuse(false); await a.js(`${f('y')}.sync.again()`); await w.until('the others arrive', async () => (await has(a, 'y')) === 'old y');
  if (await stuck('z')) await a.js(`${f('z')}.sync.again()`); await w.until('each of them', async () => (await has(a, 'z')) === 'old z'); w.check('and what was thrown away stays away', !(await a.names()).includes('x.txt'), await a.names());

  await a.safe(); const B = await w.browser(), b = await B.window(); await b.ready();
  await w.until('another computer has the same', async () => (await has(b, 'One')) === 'second words' && (await has(b, 'Two')) === 'not lost' && (await b.names()).length === 4, 20000); w.check('and nothing else', true, await b.names());
});
