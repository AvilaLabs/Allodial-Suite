// Forms with a finger. node web/forms/tests/touch.mjs
import { live, sleep } from './live.mjs';

await live('touch', 7479, async (w) => {
  const p = await w.window(), size = (width, height) => p.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  await size(412, 915); await p.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }); await p.c('Page.reload'); await sleep(500); await p.js('page.shown'); await sleep(300);
  const touch = (type, pts) => p.c('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
  const at = async (q, see = true) => { if (see) { await p.js(`(${q})?.scrollIntoView({block:'nearest'})`); await sleep(60); } const r = await p.js(`(()=>{const e=${q};if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); if (!r) throw new Error('not there: ' + q); return r; };
  const tap = async (q) => { const a = Array.isArray(q) ? q : await at(q); await touch('touchStart', [a]); await sleep(30); await touch('touchEnd', []); await sleep(330); };
  const pull = async (a, x, y) => { await touch('touchStart', [a]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [[a[0] + x * i / 10, a[1] + y * i / 10]]); await sleep(16); } await sleep(60); await touch('touchEnd', []); await sleep(330); };
  const B = (s, within = 'body') => `[...document.querySelectorAll('${within} button')].filter((e)=>e.getClientRects().length).findLast((e)=>(e.getAttribute('aria-label')||e.querySelector('span:not(.icon)')?.firstChild.textContent||e.textContent).trim()===${JSON.stringify(s)})`;
  const doc = (e) => p.js(`(()=>{const d=page.app.doc,L=Forms.listed(d.items);return ${e}})()`), titles = () => doc('L.slice(0,3).map(([,o])=>o.title)'), back = () => p.js('page.app.goBack()'), writing = () => p.js(`document.activeElement.matches('textarea,input:not([type=checkbox])')`);
  const small = (root) => p.js(`[...document.querySelectorAll('${root} :is(button,input,select)')].filter((e)=>{const r=e.getBoundingClientRect();return r.width&&!e.closest('[inert],.alf-one,.alf-switch,.alf-options,.alf-all')&&(r.height<43.5||r.width<34)}).map((e)=>(e.getAttribute('aria-label')||e.textContent)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height))`);
  const wide = () => p.js(`[...document.querySelectorAll('body *')].filter((e)=>{const r=e.getBoundingClientRect();return r.width&&!e.closest('.alf-wide,.alf-live')&&(r.right>innerWidth+1||r.left<-1)}).map((e)=>e.className)`), letters = () => p.js(`[...document.querySelectorAll('.alf :is(textarea,select,input:not([type=checkbox],[type=radio]))')].filter((e)=>e.getClientRects().length&&parseFloat(getComputedStyle(e).fontSize)<16).length`);

  // Opening a question, and changing it.
  w.same('everything is large enough', await small('.alf'), []); w.same('no word about keys', await p.js(`[...document.querySelectorAll('.alf [title]')].map((e)=>e.title).filter((x)=>/Ctrl|Alt/.test(x))`), []);
  await tap(`document.querySelectorAll('.alf-edit')[1]`); w.check('a tap opens a question', await p.js('!!page.app.builder.active')); w.check('without the keyboard', !(await writing())); w.same('its parts are large enough', await small('.alf-card.on'), []); w.same('and its letters', await letters(), 0); await p.shot('touch-open');
  await tap(B('More', '.alf-card.on')); w.same('a menu without keys', await p.js(`document.querySelectorAll('.alf-menu kbd').length`), 0); await tap([200, 80]); w.same('a finger beside only closes it', await p.js(`[!!document.querySelector('.alf-popup'),!!page.app.builder.active]`), [false, true]);
  const lines = () => doc('Forms.listed(L[1][1].options).map(([,o])=>o.text)'), was = await lines(), g = await at(`document.querySelector('.alf-card.on .alf-one .alf-grip')`), next = await at(`document.querySelectorAll('.alf-card.on .alf-one .alf-grip')[1]`, false);
  await pull(g, 0, next[1] - g[1] + 12); w.same('an option goes down by its handle', await lines(), [was[1], was[0], was[2]]);
  await tap(B('Undo', '.alf-tools')); w.same('and undone', await lines(), was);
  await tap(B('Add an option', '.alf-card.on')); w.check('a new option can be written at once', await writing()); await size(412, 480); await sleep(200); await p.type('Perhaps'); w.same('and it is there', (await lines()).at(-1), 'Perhaps');
  w.check('above the keyboard', await p.js(`(()=>{const r=document.activeElement.getBoundingClientRect(),s=document.querySelector('.alf-stage').getBoundingClientRect();return r.bottom<=innerHeight&&r.top>=s.top})()`)); await p.shot('touch-write'); await size(412, 915); await sleep(200);
  w.same('back closes the question, and then there is nothing left', [await back(), await p.js('!!page.app.builder.active'), await back()], [true, false, false]); await sleep(300);
  const first = await titles(), q = await at(`document.querySelectorAll('.alf-shown>.alf-grip')[0]`), r = await at(`document.querySelectorAll('.alf-shown>.alf-grip')[1]`, false); await pull(q, 0, r[1] - q[1] + 120); w.same('a question goes down by its handle', await titles(), [first[1], first[0], first[2]]); await tap(B('Undo', '.alf-tools')); w.same('and undone', await titles(), first);

  // Answers.
  await tap(B('Answers (8)', '.alf-tools')); w.same('the answers are large enough', await small('.alf'), []); await tap(B('Table', '.alf-results')); await tap(`document.querySelectorAll('.alf-all tbody tr')[2].children[1]`); w.same('a row opens that answer', await p.js('[page.app.results.view,page.app.results.last]'), ['one', 2]);
  await pull([300, 600], -160, 6); w.same('aside to the next one', await p.js('page.app.results.last'), 3); await pull([100, 600], 160, 6); w.same('and back again', await p.js('page.app.results.last'), 2); await pull([200, 700], 4, -160); w.same('up and down only scrolls', await p.js('page.app.results.last'), 2); await p.shot('touch-one');
  const go = []; for (let i = 0; i < 4; i++) go.push([await back(), await p.js('page.app.tab+" "+page.app.results.view')]); w.same('back goes the same way', go, [[true, 'got table'], [true, 'got sum'], [true, 'ask sum'], [false, 'ask sum']]);

  // Everywhere it fits.
  for (const [x, y] of [[360, 640], [412, 915], [915, 412]]) {
    await size(x, y); await sleep(300); w.same(`${x} by ${y}: the questions`, await wide(), []); w.check('no text is cut off', await p.js(`[...document.querySelectorAll('.alf-area')].every((e)=>e.scrollHeight<=e.clientHeight+1)`));
    await tap(B('Collect answers')); w.same(`${x} by ${y}: the menu`, await wide(), []); w.same('and what is in it', await small('.alf-popup'), []); await back();
    await tap(B('See it as others will')); w.same(`${x} by ${y}: the preview`, [await wide(), await small('.alf-preview')], [[], []]); await p.shot(`touch-preview-${x}`); await p.js(`document.querySelector('.alf-preview').close()`); await sleep(100);
  }
  await size(412, 915); await p.js('page.show(Forms.blank(),"Untitled")'); await sleep(300); w.check('a new form waits without the keyboard', !(await writing())); await tap(B('Question')); await tap(B('Stars', '.alf-menu')); w.check('a new question can be written at once', await writing()); await p.type('How was it?'); w.same('and is there', await doc('L.map(([,o])=>[o.title,o.kind])'), [['How was it?', 'rating']]);
});
