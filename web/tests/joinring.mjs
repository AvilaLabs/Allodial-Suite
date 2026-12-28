// The code that lets a computer in, in two windows of one browser, and with a keyring as the desktop app has it.
import { live, sleep } from './live.mjs';
import { keyapp } from './keyapp.mjs';
await live('joinring', 7425, async (w) => {
  const { says, sure, start, opened } = keyapp(w);
  const fails = (p, x) => p.js(`${x}.then(()=>'',(e)=>e.message)`), h1 = (p) => p.js(`$('dialog.start h1')?.textContent`);
  const codeOn = async (p) => { await w.until('it shows a code', () => p.js(`!!document.querySelector('div.code')`)); return p.js(`[...document.querySelectorAll('div.code span')].map(e=>e.textContent).join('-')`); };
  const [, a] = await start('me', 0); await sure(a); await a.add([['Mine.txt', 'with my key']]); await a.safe();

  // Two windows of one browser. Only the newer code counts.
  const G = await w.browser(), g = await G.window(); await w.until('two windows', async () => await h1(g) === 'Your files, and only yours'); await g.click(g.text('Use my other', 'dialog')); const old = await codeOn(g);
  const g2 = await G.window(); await w.until('are both at the start', async () => await h1(g2) === 'Your files, and only yours'); await g2.click(g2.text('Use my other', 'dialog')); const code = await codeOn(g2);
  await w.until('the first one says that its code is over', async () => /shows a newer code/.test(await says(g))); w.check('and it is', /No computer is waiting/.test(await fails(a, `real.keys.letIn('${old}')`)));
  // As in the desktop app, where the keyring has a key for the notes.
  const ring = (more = '') => G.inWorker(`lock=new Uint8Array(32).fill(5);${more}1`); w.check('there is a keyring', await ring() === 1);
  await a.js(`real.keys.letIn('${code}')`); await w.until('both see that it was let in', async () => /Are these your files/.test(await says(g)) && /Are these your files/.test(await says(g2))); await g.close(); await g2.click(g2.text('Yes', 'dialog')); await w.until('it opens', opened(g2)); await sleep(500);
  w.check('and the keyring keeps the key, so nothing is asked', await g2.js(`S.kept&&S.how==='other'&&!$('dialog.box')`)); await g2.js(`go('computers')`); w.check('nor offered', !/Open it with Allodial Key/.test(await g2.js(`$('#page').innerText`)));
  await sleep(2500); await g2.load(); await w.until('without the keyring it asks', async () => /doesn’t keep your key/.test(await says(g2))); await ring('given();'); await w.until('with it, it opens by itself', opened(g2)); w.check('with everything there is', (await g2.names()).join() === 'Mine.txt');
});
