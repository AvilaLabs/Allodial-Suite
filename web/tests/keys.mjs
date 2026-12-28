// Keys that are further on than Drive is, or earlier, or missing.
import { live, sleep, textOf } from './live.mjs';
import { answer, everyday, keyapp } from './keyapp.mjs';
await live('keys', 7418, async (w) => {
  const { asked, bring, earlier, says, give, start, opened } = keyapp(w);
  const me = 'me', [B, b] = await start(me, 0);
  await w.until('it opens', opened(b)); await b.add([['Mine.txt', 'with my key'], ['Two.txt', '2']]); await b.safe();
  // It has gone on once, so that there is something under two keys.
  const [N, n] = await start(me, 1); await n.click(n.text('Yes, look', 'dialog')); await bring(N, answer(me, await asked(n), 1));
  const goOn = async (p, g) => { await w.until('a newer key is there', () => p.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await p.click(p.text('Use the new key', 'dialog')); if (!g) return; await give(B, p, 'Continue', me, g); };
  await goOn(n); await w.until('one goes on', () => n.js(`!$('dialog')&&S.number===1&&!S.over`), 15000);
  await goOn(b, 1); await w.until('and the other follows', () => b.js(`!$('dialog')&&S.number===1&&!S.over`), 15000);
  let url;
  // an app that is further than Drive was ever used
  const [L, l] = await start(me, 4);
  for (const g of [3, 2, 1]) {
    await w.until('it asks about earlier keys', async () => /used Drive before/.test(await says(l))); if (g === 3) await l.shot('app-before');
    await l.click(l.text('Yes, look', 'dialog')); url = await asked(l); w.check('for one at a time', earlier(url) === String(g), url); await bring(L, answer(me, url, 4)); await sleep(300);
  }
  await w.until('the files are there, and the newer key is offered', async () => (await l.names()).length === 2 && await l.js(`$('dialog h2')?.textContent==='There is a new key'`)); await l.shot('app-newer');
  await l.click(l.text('Use the new key', 'dialog')); await w.until('it goes to the newest', () => l.js(`!$('dialog')&&S.number===4&&!S.over`), 15000); await l.safe();
  // the app has gone on once more, and this one missed what the others have now
  await w.until('the second one hears of it', () => b.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await b.click(b.text('Use the new key', 'dialog')); await give(B, b, 'Continue', me, 6);
  await w.until('it needs those in between', async () => /replaced more than once/.test(await says(b))); await b.shot('app-between'); url = await give(B, b, 'Ask for them', me, 6); w.check('all of them', earlier(url) === '5,4,3,2', url);
  await w.until('and ends at the newest', () => b.js(`!$('dialog')&&S.number===6&&!S.over`), 15000); await b.add([['Six.txt', '6']]); await b.safe();
  // one that was closed all the while
  await l.load(); await w.until('it asks for the key', async () => /doesn’t keep your key/.test(await says(l))); await give(L, l, 'Use Allodial Key', me, 6);
  await w.until('and then for the one it had', async () => /Your key was replaced/.test(await says(l))); await l.shot('app-older'); url = await give(L, l, 'Continue', me, 6); w.check('which is number 4', earlier(url) === '4', url);
  await w.until('with both it can go on', () => l.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await l.click(l.text('Use the new key', 'dialog')); await w.until('at once', () => l.js(`!$('dialog')&&S.number===6&&!S.over`), 15000);
  w.check('nothing is missing', (await l.names()).join() === 'Mine.txt,Six.txt,Two.txt', await l.names());
  // a seed was added: the number stays, and the key from before comes along
  const other = 'me, with two seeds'; const [, s] = await start(other, 6, [everyday(me, 6)]);
  await w.until('it opens what was there', async () => (await s.names()).length === 3 && await s.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await s.click(s.text('Use the new key', 'dialog')); await w.until('and seals it with the new key', () => s.js(`!$('dialog')&&S.number===6&&S.generation===4&&!S.over`), 15000); await s.safe();
  const [, z] = await start(other, 6); await w.until('that one is enough from then on', async () => (await z.names()).length === 3 && await textOf(z, 'Mine.txt') === 'with my key', 15000);
  const [, f] = await start('new here', 2);
  await w.until('somebody new is asked', async () => /used Drive before/.test(await says(f))); await f.click(f.text('No, start', 'dialog')); await w.until('it starts with nothing, under the newest key', () => f.js(`S.ready&&!$('dialog.start')&&S.number===2&&!S.files.size`));
});
