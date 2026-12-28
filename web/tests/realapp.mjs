// The real Allodial Key app, with the test words. ALLODIAL_KEY is the `host` folder of its repository, and without it there
// is nothing to do here. It gets a port of its own, so it is never the one that may be running on this computer.
import { live, sleep } from './live.mjs';
import { spawn } from 'node:child_process';
if (process.env.ALLODIAL_KEY) await live('realapp', 7423, async (w) => {
  const words = 'abandon '.repeat(11) + 'about', app = spawn('python3', ['-m', 'authority.app', '--software-seed', words, '--port', '47111'], { cwd: process.env.ALLODIAL_KEY, stdio: 'ignore', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  w.app = 47111;
  try {
    await sleep(1500);
    const D = await w.browser(), d = await D.window(); await d.ready(); await d.add([['Test.txt', 'test words']]); await d.safe();
    const E = await w.browser(), e = await E.window(); await w.until('the last one asks', () => e.js(`!!$('dialog.start')`)); await e.click(e.text('Use Allodial Key', 'dialog'));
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
    await w.until('its key opens the same files as the test words', async () => (await e.names()).join() === 'Test.txt', 10000);
  } finally { app.kill(); }
});
