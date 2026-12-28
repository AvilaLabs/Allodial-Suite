// A board of notes from the side bar, on two computers with a real host behind them.
import { live, sleep } from './live.mjs';
await live('notes', 7426, async (w) => {
  const F = `[...S.files.values()].find((f)=>f.type==='note')`, words = (p) => p.js(`(async()=>{const f=${F};return f?Notes.text(await bytesOf(f,cur(f))):''})()`), shut = (p) => p.js(`document.querySelector('dialog.viewer').leave?.(true)??document.querySelector('dialog.viewer').close()`);
  // A real key first, as that is what begins a note.
  const begin = async (p, t) => { await p.key(t[0]); await sleep(250); await p.type(t.slice(1)); };
  const inside = (p, t) => p.js(`(document.querySelector('dialog.viewer')?.innerText||'').includes(${JSON.stringify(t)})`);
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.click('[data-own=note]'); await w.until('the side bar makes a board', () => a.js(`!!document.querySelector('dialog.viewer .program')?.innerText`)); await sleep(600);
  await begin(a, 'milk and bread'); await sleep(200); await a.key('Escape'); await sleep(500); await a.shot('notes-one');
  await w.until('a note is written by just typing', async () => (await words(a)).includes('milk and bread'), 15000); w.check('and is on the board', await inside(a, 'milk and bread'));
  await shut(a); await a.safe(); w.check('one file', (await a.names()).join() === 'Notes.alnotes', await a.names());
  // both boards open, both writing
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has it', async () => (await words(b)).includes('milk'));
  for (const p of [a, b]) { await p.click('[data-own=note]'); await w.until('it opens', () => inside(p, 'milk and bread')); await sleep(500); }
  await begin(a, 'from the first'); await begin(b, 'from the second'); await sleep(200); await Promise.all([a.key('Escape'), b.key('Escape')]);
  for (const p of [a, b]) await w.until('both notes are on it', async () => await inside(p, 'from the first') && await inside(p, 'from the second'), 30000);
  await b.shot('notes-two'); await shut(a); await shut(b); await a.safe(); await b.safe();
  await w.until('and in the file, once each', async () => { const l = [await words(a), await words(b)]; return l[0] === l[1] && ['from the first', 'from the second', 'milk and bread'].every((t) => l[0].split(t).length === 2); });
  w.check('still one file', (await a.names()).length === 1 && (await b.names()).length === 1, await a.names());
});
