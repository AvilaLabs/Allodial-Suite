// The real Allodial Key app, with the test words. ALLODIAL_KEY is the `host` folder of its repository, and without it there
// is nothing to do here. It gets a port of its own, so it is never the one that may be running on this computer.
import { live, sleep } from './live.mjs';
import { spawn } from 'node:child_process';
if (process.env.ALLODIAL_KEY) await live('realapp', 7423, async (w) => {
  const words = 'abandon '.repeat(11) + 'about', run = (seed, port) => spawn('python3', ['-m', 'authority.app', '--software-seed', seed, '--port', String(port)], { cwd: process.env.ALLODIAL_KEY, stdio: 'ignore', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const app = run(words, 47111), second = run('legal winner thank year wave sausage worth useful legal winner thank yellow', 47112);
  w.app = 47111;
  try {
    await sleep(1500);
    const D = await w.browser(), d = await D.window(); await d.ready(); await d.add([['Test.txt', 'test words']]); await d.safe();
    const E = await w.browser(), e = await E.window(); await w.until('the last one asks', () => e.js(`!!$('dialog.start')`)); await e.click(e.text('Use Allodial Key', 'dialog'));
    const press = async (which, B = E) => {
    const list = async () => (await B.raw('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page' && t.url.startsWith('http'));
    await w.until('the real app has a tab', async () => (await list()).length === 2);
    const at = (await list()).find((t) => t.url.includes(`:${w.app}`)), sid = (await B.raw('Target.attachToTarget', { targetId: at.targetId, flatten: true })).result.sessionId;
    const inApp = async (x) => (await B.raw('Runtime.evaluate', { expression: x, returnByValue: true }, sid)).result.result.value;
    await w.until('the real app asks', async () => /program:allodial-suite wants you to/.test(await inApp('document.body?.innerText')));
    await inApp(`document.querySelector('form[action="/${which}"] button').click()`);
    await w.until('the tab with the answer closes', async () => (await list()).length === 1);
    };
    await press('deny'); await w.until('Drive hears of a no', () => e.js(`/said no in Allodial Key/.test($('dialog').innerText)`)); await e.click(e.text('Try again', 'dialog'));
    await press('approve'); await w.until('and shows what a yes would open', () => e.js(`/Are these your files[^]*Test.txt/.test($('dialog').innerText)`)); await e.click(e.text('Yes, open', 'dialog'));
    await w.until('its key opens the same files as the words', async () => (await e.names()).join() === 'Test.txt', 10000);
    // Another computer, whose Allodial Key has a seed of its own
    w.app = 47112;
    const F = await w.browser(), f = await F.window(); await w.until('another computer starts', () => f.js(`!!$('dialog.start')`)); await f.click(f.text('Use my other', 'dialog')); await w.until('it shows a code', () => f.js(`!!$('div.code')`));
    await e.js(`real.keys.letIn(${JSON.stringify(await f.js(`[...document.querySelectorAll('div.code span')].map((s)=>s.textContent).join('')`))})`); await w.until('it is let in', () => f.js(`/Are these your files[^]*Test.txt/.test($('dialog').innerText)`)); await f.click(f.text('Yes, open', 'dialog'));
    await w.until('it asks how to open the next time', () => f.js(`/open here next time/.test($('dialog.box')?.innerText)`)); await f.click(f.text('Use Allodial Key', 'dialog.box')); await press('approve', F);
    await w.until('its own app has answered', () => f.js(`/in the window of Allodial Key/.test($('dialog.box')?.innerText)`)); await f.click(f.text('Yes, in', 'dialog')); await w.until('it is used', () => f.js(`S.how==='door'`)); await sleep(2500);
    await f.load(); await w.until('it asks at the next start', () => f.js(`/doesn’t keep your key/.test($('dialog.start')?.innerText)`)); await f.click(f.text('Use Allodial Key', 'dialog')); await press('approve', F);
    await w.until('and opens with its own app', async () => await f.js(`S.ready&&!$('dialog.start')`) && (await f.names()).join() === 'Test.txt');
  } finally { app.kill(); second.kill(); }
});
