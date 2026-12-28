// A computer that has another Allodial Key, or none, is let in with a code by one where Drive is open.
import { live, sleep, textOf } from './live.mjs';
import { keyapp } from './keyapp.mjs';
import { readdirSync } from 'node:fs';
await live('join', 7424, async (w) => {
  const { asked, reply, says, give, sure, start, opened } = keyapp(w);
  const me = 'me', second = 'my second computer', forger = 'forger', stored = () => readdirSync(w.dir + '/drive', { recursive: true }).filter((n) => /pieces/.test(n)).length;
  const fails = (p, x) => p.js(`${x}.then(()=>'',(e)=>e.message)`), h1 = (p) => p.js(`$('dialog.start h1')?.textContent`), h2 = (p) => p.js(`$('dialog.box h2')?.textContent`);
  const codeOn = async (p) => { await w.until('it shows a code', () => p.js(`!!document.querySelector('div.code')`)); return p.js(`[...document.querySelectorAll('div.code span')].map(e=>e.textContent).join('-')`); };
  const typeIn = async (p, code) => { await p.js(`go('computers')`); await p.click(p.text('Let a computer in')); await p.type(code); await sleep(150); };
  const [A, a] = await start(me, 0); await sure(a); await a.add([['Mine.txt', 'with my key']]); await a.safe();

  const B = await w.browser(), b = await B.window(); await w.until('a new computer asks', async () => await h1(b) === 'Your files, and only yours'); await b.shot('join-welcome');
  await b.click(b.text('Use my other', 'dialog')); let code = await codeOn(b); await b.shot('join-code');
  w.check('sixteen letters and digits', /^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/.test(code), code);
  // a code that nobody shows, then the right one in small letters and without lines
  await typeIn(a, (code[0] === 'A' ? 'B' : 'A') + code.slice(1)); await a.click(a.text('Let it in', 'dialog')); await w.until('a wrong code is noticed', async () => /No computer is waiting/.test(await says(a))); await a.shot('join-type');
  await a.type(code.replaceAll('-', ' ').toLowerCase()); await a.click(a.text('Let it in', 'dialog')); await w.until('the right one is taken', async () => await h2(a) === 'It has your key now'); await a.click(a.text('Done', 'dialog'));
  await w.until('the new one shows what is there', async () => /Are these your files/.test(await says(b)) && (await says(b)).includes('Mine.txt')); await b.shot('join-sure');
  w.check('a code works once', /used already/.test(await fails(a, `real.keys.letIn('${code}')`)));
  await b.click(b.text('Yes', 'dialog')); await w.until('it is open', opened(b)); w.check('with everything', await textOf(b, 'Mine.txt') === 'with my key');

  // The Allodial Key of that computer. Somebody else could answer first, and only the person can tell.
  await w.until('it asks how to open next time', async () => /open here next time/.test(await h2(b))); await b.shot('join-next');
  let before = stored(); await give(B, b, 'Use Allodial Key', forger, 0); await w.until('it asks who answered', async () => /in the window of Allodial Key/.test(await h2(b))); await b.shot('join-door');
  w.check('nothing was left for that key', stored() === before); await b.click(b.text('No', 'dialog.box')); B.given = {}; w.check('nor after a no', stored() === before && await b.js('S.how') === 'other');
  await b.js(`go('computers')`); await b.shot('join-computers'); await b.click(b.text('Open it with Allodial Key')); await give(B, b, 'Use Allodial Key', second, 0); await w.until('the real one', async () => /in the window of Allodial Key/.test(await h2(b))); await b.click(b.text('Yes, in', 'dialog'));
  await w.until('is used from now on', async () => await b.js(`!$('dialog.box')&&S.how==='door'`)); await b.add([['Second.txt', 'from there']]); await b.safe();

  await b.load(); await w.until('it asks at the next start', async () => /doesn’t keep your key/.test(await says(b))); await b.shot('join-again');
  await give(B, b, 'Use Allodial Key', forger, 0); await w.until('another key doesn’t open it', async () => /doesn't open your files here/.test(await says(b))); await b.click(b.text('Back', 'dialog'));
  await give(B, b, 'Use Allodial Key', second, 0); await w.until('its own does', opened(b));
  // another browser on that computer, whose app has replaced its key meanwhile
  const [C, c] = await start(second, 1, []).then(async (x) => x); await w.until('one that has never seen that key can’t', async () => /used Drive before/.test(await says(c)));
  await c.click(c.text('Yes, look', 'dialog')); await reply(C, second, await asked(c), 1); await sure(c, 'Second.txt'); await w.until('with the earlier one it opens', opened(c)); await c.safe();
  await sleep(2500); C.given = {}; await c.load(); await w.until('it asks', async () => /doesn’t keep your key/.test(await says(c))); await give(C, c, 'Use Allodial Key', second, 1); await w.until('and the new one is enough from then on', opened(c));

  // One that has files of its own keeps them.
  const [, x] = await start('has files', 0); await sure(x); await x.add([['Own.txt', 'x']]); await x.safe();
  const D = await w.browser(), d = await D.window(); await w.until('a third one starts', async () => await h1(d) === 'Your files, and only yours'); await d.click(d.text('Use my other', 'dialog')); await a.js(`real.keys.letIn(${JSON.stringify(await codeOn(d))})`); await sure(d, 'Mine.txt'); await w.until('a third is in', async () => /open here next time/.test(await h2(d)));
  await give(D, d, 'Use Allodial Key', 'has files', 0); await w.until('a key with other files isn’t taken', async () => /opens other files/.test(await says(d))); D.given = {};
  // The one that Drive's key comes from needs no door.
  await give(D, d, 'Try again', me, 0); await w.until('mine is noticed', async () => await d.js(`!$('dialog.box')&&S.how==='app'`)); await d.safe();

  // My computers go on with a new key.
  await a.js(`theNextKey(dialog(),null,()=>window.went=true)`); await a.js(`$('dialog.box').showModal()`); await give(A, a, 'Continue', me, 1); await w.until('there is a new key', () => a.js('window.went')); await a.js(`($('dialog.box').shut(),real.nextKey(null))`); await w.until('it is in use', () => a.js('S.number===1&&!S.over'), 15000);
  await w.until('the second one hears of it', async () => await h2(b) === 'There is a new key', 15000); w.check('it can’t let anybody in now', /newer key/.test(await fails(b, `real.keys.letIn('0000-0000-0000-0000')`)));
  await b.click(b.text('Use the new key', 'dialog')); code = await codeOn(b); await b.shot('join-over'); await typeIn(a, code); await a.click(a.text('Let it in', 'dialog')); await w.until('it is let in again', () => b.js(`!$('dialog.box')&&S.generation===1&&!S.over&&S.how==='door'`), 15000); await a.click(a.text('Done', 'dialog'));
  await b.add([['Third.txt', '3']]); await b.safe(); await sleep(2500); await b.load(); await w.until('the next start', async () => /doesn’t keep your key/.test(await says(b))); await give(B, b, 'Use Allodial Key', second, 0); await w.until('works with its own key as before', opened(b)); w.check('under the new one', await b.js('S.generation') === 1 && (await b.names()).join() === 'Mine.txt,Second.txt,Third.txt', await b.names());
  await b.js(`go('computers')`); await b.js(`stolen(S.computers.find((c)=>!c.here))`); await b.click(b.text('Put nothing back', 'dialog')); await w.until('it says where a new key comes from', async () => /Your own Allodial Key makes/.test(await says(b))); await b.shot('join-stolen');
});
