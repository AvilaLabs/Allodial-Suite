// A form on two computers, with a real host behind them.
import { live, sleep } from './live.mjs';
await live('forms', 7424, async (w) => {
  const F = `[...S.files.values()].find((f)=>cur(f).name==='Lunch.alform')`, doc = (p) => p.js(`(async()=>{const f=${F};return JSON.stringify(Forms.read(await bytesOf(f,cur(f))))})()`).then((s) => s && JSON.parse(s));
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.click(a.text('Add', 'aside')); await a.click(a.text('New form')); await w.until('a new form opens', () => a.js(`!!document.querySelector('dialog.viewer .alf')`)); await sleep(400);
  await a.type('Lunch'); await a.key('Enter'); await sleep(200); await a.click('[data-k=add]'); await sleep(200); await a.shot('forms-add'); await a.click('.alf-menu button'); await sleep(200); await a.type('Who is coming?');
  await w.until('it is kept under its name', async () => Object.values((await doc(a))?.items || {}).some((i) => i.title === 'Who is coming?'), 15000);
  await a.js(`document.querySelector('dialog.viewer').leave?.(true)??document.querySelector('dialog.viewer').close()`); await a.safe();
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has it', async () => Object.keys((await doc(b))?.items || {}).length === 1);
  // answers come in on both at the same time
  const put = (p, id, text) => p.js(`(async()=>{const f=${F},d=Forms.read(await bytesOf(f,cur(f))),q=Object.keys(d.items)[0],got=Forms.edit.addAnswer(d,{[q]:'${text}'},1800000000000,'${id}'),n=Forms.write(got);change([[f,{body:holding(Forms,n),size:n.length}]],'edited');return Object.keys(Forms.read(n).answers).length})()`);
  w.check('an answer on each', (await Promise.all([put(a, 'answeranswer0001', 'Ana'), put(b, 'answeranswer0002', 'Ben')])).join() === '1,1');
  await w.until('both have both', async () => { const l = [await doc(a), await doc(b)].map((d) => Object.keys(d.answers).sort().join()); return l[0] === l[1] && l[0] === 'answeranswer0001,answeranswer0002'; });
  w.check('and there is one file', (await a.names()).join() === 'Lunch.alform' && (await b.names()).join() === 'Lunch.alform', await a.names());
  await a.js(`view(${F})`); await w.until('it opens again', () => a.js(`!!document.querySelector('dialog.viewer .alf')&&document.querySelector('dialog.viewer').innerText.includes('Answers (2)')`)); await a.shot('forms-open');
});
