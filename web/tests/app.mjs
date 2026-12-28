// Opening Drive with the Allodial Key app, and a new key after a computer was stolen.
import { live, sleep, textOf } from './live.mjs';
import { NAME, answer, everyday, keyapp } from './keyapp.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
await live('app', 7416, async (w) => {
  const { asked, bring, earlier, says, give, sure, start, opened } = keyapp(w);
  const me = 'me', A = await w.browser(), a = await A.window();
  await w.until('it starts with a question', () => a.js(`!!$('dialog.start')`));
  const tabs = async () => (await A.raw('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page').length, before = await tabs();
  await a.click(a.text('Use Allodial Key', 'dialog')); await a.shot('app-waiting'); w.check('in a tab of its own', await tabs() === before + 1);
  let url = await asked(a), q = new URL(url).searchParams;
  w.check('it asks the app on this computer', url.startsWith('http://127.0.0.1:47110/authorize?') && q.get('context') === NAME && q.get('return') === 'http://127.0.0.1:7416/' && !q.has('earlier') && !q.has('from'), url);
  const good = answer(me, url, 0), bad = good.slice(0, -2) + (good.endsWith('00') ? '01' : '00');
  const refused = async () => /can’t be read|can't be read/.test(await says(a));
  await bring(A, bad, refused); await w.until('a spoiled answer is refused', refused); await a.shot('app-refused');
  await give(A, a, 'Try again', me, 0); await sure(a);
  await w.until('the window that asked goes on by itself', opened(a));
  await a.add([['Mine.txt', 'with my key']]); await a.safe();
  // the key isn't kept, so it takes the app again
  await a.load(); await w.until('it asks again the next time', async () => /doesn’t keep your key/.test(await says(a))); await a.shot('app-again');
  await give(A, a, 'Use Allodial Key', 'somebody else', 0); await w.until('another Allodial Key doesn’t open it', async () => /doesn’t open your files/.test(await says(a)));
  await a.click(a.text('Back', 'dialog')); url = await give(A, a, 'Use Allodial Key', me, 0); w.check('nothing earlier is asked for', earlier(url) === null, url); await w.until('the right one does', opened(a)); w.check('with everything', await textOf(a, 'Mine.txt') === 'with my key');
  const key = everyday(me, 0), kept = () => readdirSync(A.prof, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).filter((f) => { try { const b = readFileSync(f); return b.includes(key) || b.includes(key.toString('hex')); } catch { return false; } });
  w.check('the key is nowhere in the profile', !kept().length, kept());
  // a computer is stolen: first the app needs a new key
  const [B, b] = await start(me, 0); await sure(b, 'Mine.txt');
  await w.until('the other has it too', async () => (await b.names()).join() === 'Mine.txt'); await b.add([['Two.txt', '2']]); await b.safe();
  const theft = async () => { await a.js(`go('computers')`); await sleep(500); await a.js(`stolen(S.computers.find(c=>!c.here))`); await sleep(500); await a.click(a.text('Put nothing back', 'dialog')); };
  await theft(); await a.shot('app-replace');
  await give(A, a, 'I replaced it', me, 0); await w.until('the old key alone doesn’t do', async () => /still has the key from before/.test(await says(a)));
  await give(A, a, 'Try again', 'somebody else', 1); await w.until('a new key alone doesn’t do', async () => /key you have now is missing/.test(await says(a))); await a.shot('app-missing');
  await a.click(a.text('Cancel', 'dialog')); await sleep(300); w.check('and leaves it if nobody says so', await a.js(`S.number===0&&!S.over&&!$('dialog')`));
  await theft(); url = await give(A, a, 'I replaced it', me, 1); w.check('the right one brings both', earlier(url) === null, url);
  await w.until('it asks once more', async () => /^Lock out/.test(await says(a))); await a.click(a.text('Lock it out', 'dialog')); await w.until('it is locked out', () => a.js(`$('dialog h2')?.textContent.endsWith('is locked out')`), 15000); await a.click(a.text('Done', 'dialog'));
  await w.until('the other hears of it', () => b.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await b.click(b.text('Use the new key', 'dialog'));
  await give(B, b, 'Continue', me, 1); await w.until('and is on it with no more questions', () => b.js(`!$('dialog')&&S.number===1&&!S.over`), 15000);
  // a new browser gets only the newest key, and has the files from before all the same
  const [, n] = await start(me, 1); await sure(n, 'Two.txt');
  await w.until('it has all files', async () => (await n.names()).join() === 'Mine.txt,Two.txt' && await textOf(n, 'Mine.txt') === 'with my key');
});
