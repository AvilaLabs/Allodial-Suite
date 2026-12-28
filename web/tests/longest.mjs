// The longest answer the Allodial Key app gives. It has 300 keys, and nothing on the way may cut it off.
import { live, textOf } from './live.mjs';
import { answer, everyday, keyapp } from './keyapp.mjs';
await live('longest', 7422, async (w) => {
  const { asked, bring, give, sure, start, opened } = keyapp(w), me = 'me';
  const many = (who) => Array.from({ length: 299 }, (_, i) => [i, everyday(who, i)]);
  const [, a] = await start(me, 0); await sure(a); await a.add([['Mine.txt', 'with my key']]); await a.safe();
  const M = await w.browser(), m = await M.window(); await w.until('it asks', () => m.js(`!!$('dialog.start')`));
  await m.click(m.text('Use Allodial Key', 'dialog')); const long = answer(me, await asked(m), 299, [], many(me)); w.check('300 keys', long.split('=').pop().length === 21698, long.length);
  let t = Date.now(); await bring(M, long); await sure(m, 'Mine.txt'); await w.until('all of it arrives', async () => (await m.names()).join() === 'Mine.txt'); w.check('and the last of them opens the file', await textOf(m, 'Mine.txt') === 'with my key');
  await w.until('the newest is offered', () => m.js(`$('dialog h2')?.textContent==='There is a new key'`)); await m.click(m.text('Use the new key', 'dialog')); await w.until(`and used (${Date.now() - t} ms)`, () => m.js(`!$('dialog')&&S.number===299&&!S.over`), 15000);
  // none of them was ever used
  const O = await w.browser(), o = await O.window(); await w.until('it asks', () => o.js(`!!$('dialog.start')`)); O.given = { nobody: many('nobody') }; t = Date.now();
  await give(O, o, 'Use Allodial Key', 'nobody', 299); await sure(o); await w.until('300 that nobody used', opened(o)); t = Date.now() - t; w.check(`open as well, ${t} ms`, t < 25000, t);
});
