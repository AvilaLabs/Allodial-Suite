// A key that somebody makes in Drive, in the real Allodial Key app. ALLODIAL_KEY is the `host` folder of its repository, and without it there
// is nothing to do here. It gets a port of its own, so it is never the one that may be running on this computer.
import { live, sleep } from './live.mjs';
import { keyapp } from './keyapp.mjs';
import { spawn } from 'node:child_process';
if (process.env.ALLODIAL_KEY) await live('realapp', 7423, async (w) => {
  // Drive makes the key, and the app gets its words.
  const D = await w.browser(), d = await D.window(); await w.until('somebody new', () => d.js(`!!$('dialog.start')`)); for (const t of ['This is my first one', 'Next', 'On this computer']) await d.click(d.text(t, 'dialog')); await w.until('the key is there', () => d.js(`$('dialog.start h1').textContent==='This is your Allodial Key'&&!$('.waits')`)); await d.click(d.text('Write it down', 'dialog')); await w.until('gets words', () => d.js(`document.querySelectorAll('.words li').length===12`));
  const words = await d.js(`[...document.querySelectorAll('.words li')].map(l=>l.textContent).join(' ')`); await d.js(`real.keys.choose('a password for it').then(()=>real.keys.words(${JSON.stringify(words)}))`);
  await w.until('and Drive opens', () => d.js('S.ready')); await d.add([['Test.txt', 'my own']]); await d.safe();
  const app = spawn('python3', ['-m', 'authority.app', '--software-seed', words, '--port', '47111'], { cwd: process.env.ALLODIAL_KEY, stdio: 'ignore', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const { toApp } = keyapp(w); w.app = 47111;
  try {
    await sleep(1500);
    const E = await w.browser(), e = await E.window(); await w.until('the last one asks', () => e.js(`!!$('dialog.start')`)); await toApp(e);
    const press = async (which) => {
    const list = async () => (await E.raw('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page' && t.url.startsWith('http'));
    await w.until('the real app has a tab', async () => (await list()).length === 2);
    const at = (await list()).find((t) => t.url.includes(':47111')), sid = (await E.raw('Target.attachToTarget', { targetId: at.targetId, flatten: true })).result.sessionId;
    const inApp = async (x) => (await E.raw('Runtime.evaluate', { expression: x, returnByValue: true }, sid)).result.result.value;
    await w.until('the real app asks', async () => /program:allodial-suite wants you to/.test(await inApp('document.body?.innerText')));
    await inApp(`document.querySelector('form[action="/${which}"] button').click()`);
    await w.until('the tab with the answer closes', async () => (await list()).length === 1);
    };
    await press('deny'); await w.until('Drive hears of a no', () => e.js(`/said no in Allodial Key/.test($('dialog').innerText)`)); await e.click(e.text('Try again', 'dialog'));
    await press('approve'); await w.until('and shows what a yes would open', () => e.js(`/Are these your files[^]*Test.txt/.test($('dialog').innerText)`)); await e.click(e.text('Yes, open', 'dialog'));
    await w.until('the app opens the same files with the words from Drive', async () => (await e.names()).join() === 'Test.txt', 10000);
  } finally { app.kill(); }
});
