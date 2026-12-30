// A phone: fingers scroll, tap, hold to choose, slide along the letters, and go back with the button of the phone.
import { live, book, sleep } from './live.mjs';

await live('touch', 7477, async (w) => {
  const p = await w.window(), b = book(p);
  await p.size(412, 915, true); await p.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }); await p.load(); await p.js('page.shown'); await sleep(300);
  const touch = (type, pts) => p.c('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
  const tap = async (q, hold = 30) => { const at = Array.isArray(q) ? q : await p.pos(q); if (!at) throw new Error('not there: ' + q); await touch('touchStart', [at]); await sleep(hold); await touch('touchEnd', []); await sleep(320); };
  const slide = async (a, z, n = 10) => { await touch('touchStart', [a]); for (let i = 1; i <= n; i++) { await touch('touchMove', [[a[0] + (z[0] - a[0]) * i / n, a[1] + (z[1] - a[1]) * i / n]]); await sleep(14); } };
  const label = (s) => `([...document.querySelectorAll('button,a')].find((e)=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&(e.getAttribute('aria-label')||e.textContent).trim()===${JSON.stringify(s)}))`;
  const back = () => p.js('page.now.program.back()'), at = () => p.js('page.app.at'), chosen = () => p.js('page.app.picked.size'), top = () => p.js('page.app.list.box.scrollTop');
  const small = (root) => p.js(`[...document.querySelectorAll('${root} :is(button,a,input,select,textarea)')].filter((e)=>{const r=e.getBoundingClientRect();return r.width&&getComputedStyle(e).visibility==='visible'&&!e.matches('[type=checkbox],[type=search]')&&r.height<43.5}).map((e)=>(e.getAttribute('aria-label')||e.textContent)+' '+Math.round(e.getBoundingClientRect().height))`);

  w.check('the list is there, and nobody is open', (await at()) === 'list'); w.same('all buttons are large enough', await small('.alc'), []);
  w.check('the plus is near the thumb', await p.js(`(()=>{const r=document.querySelector('.alc-new').getBoundingClientRect();return r.top>800&&r.left>300})()`));
  await slide([200, 700], [200, 400]); await touch('touchEnd', []); await sleep(400); w.check('a finger scrolls', (await top()) > 150, await top()); w.same('and opens and chooses nobody', [await at(), await chosen()], ['list', 0]);
  const s = await p.pos('.alc-side span:first-child'), l = await p.pos('.alc-side span:nth-last-child(3)'); await slide(s, l); w.check('the letters go through the list', (await top()) > 900 && await p.js(`!page.app.list.bubble.hidden`), await top()); await p.shot('contacts-letters'); await touch('touchEnd', []); await sleep(100); w.check('and the large letter goes', await p.js('page.app.list.bubble.hidden'));

  await slide(s, l); await touch('touchEnd', []); await sleep(60); await tap(await b.row('Clara Hoffmann')); w.same('a tap right after the letters opens', [await at(), await chosen()], ['person', 0]); await back(); await sleep(200);
  // The page has a lot to do just after the finger came down, and the finger is gone before it hears of it.
  const busy = async (hold, ms = 600) => { const q = await b.row('Clara Hoffmann'); await p.js(`addEventListener('pointerdown',()=>{setTimeout(()=>{const t=performance.now();while(performance.now()-t<${ms});},0)},{once:true});1`); const d = touch('touchStart', [q]); await sleep(hold); await Promise.all([d, touch('touchEnd', [])]); await sleep(500); return [await at(), await chosen()]; };
  for (const ms of [420, 450, 600]) { w.same(`a tap opens on a page that is busy for ${ms} ms`, await busy(60, ms), ['person', 0]); await back(); await sleep(200); } w.same('holding still chooses there', await busy(900), ['list', 1]); await back(); await sleep(200);
  await tap(await b.row('Clara Hoffmann')); w.same('a tap opens', [await at(), await b.text('.alc-who h1')], ['person', 'Clara Hoffmann']); await p.shot('contacts-person');
  w.same('call, text and write', await p.js(`[...document.querySelectorAll('.alc-doing > *')].map((e)=>e.textContent.trim())`), ['Call', 'Text', 'Write']);
  await tap(label('Call')); w.same('with two numbers it asks for one', await p.js(`document.querySelectorAll('.alc-menu button').length`), 2); await tap([60, 700]); w.same('a tap beside only closes that', [await p.js(`document.querySelectorAll('.alc-popup').length`), await at()], [0, 'person']);
  await tap(label('More')); w.same('no word about keys', await p.js(`document.querySelectorAll('.alc-popup kbd').length+[...document.querySelectorAll('.alc [title]')].filter((e)=>/\\(.+\\)$/.test(e.title)).length`), 0); w.same('and back closes the menu', [await back(), await at(), await p.js(`!document.querySelector('.alc-popup')`)], [true, 'person', true]);
  await tap(label('Edit')); w.check('the form opens without the keyboard', await p.js(`!!page.app.form&&!document.activeElement.matches('input,textarea')`)); w.same('its fields are large enough', await small('.alc-right2'), []);
  w.same('and do not make the page jump', await p.js(`[...document.querySelectorAll('.alc-form :is(input,select,textarea)')].filter((e)=>parseFloat(getComputedStyle(e).fontSize)<16).length`), 0);
  await tap(`(document.querySelector('.alc-form [data-name=last]'))`); await p.type('X'); await sleep(60); w.same('back keeps what was typed', [await back(), await p.js('!page.app.form'), await at(), /X/.test(await b.text('.alc-who h1'))], [true, true, 'person', true]); await p.js('page.app.undo()'); await sleep(60);
  await back(); await sleep(300); w.same('and then it goes to the list', await at(), 'list');

  await tap(await b.row('Clara Hoffmann'), 560); w.same('holding chooses, and opens nothing', [await chosen(), await at(), await p.js(`!document.querySelector('.alc-popup')`)], [1, 'list', true]); await p.shot('contacts-chosen');
  await tap(await b.row('Bo Lindqvist')); w.same('then a tap chooses more', [await chosen(), await at()], [2, 'list']); w.same('and back chooses nobody', [await back(), await chosen()], [true, 0]);
  await tap('.alc-new'); await p.size(412, 480, true); await sleep(150); w.check('somebody new, beside the keyboard', await p.js(`document.activeElement.dataset.name==='first'&&document.activeElement.getBoundingClientRect().bottom<480`)); await p.size(412, 915, true); await back(); await sleep(300); w.same('nothing typed, nobody made', [await at(), (await b.names()).length], ['list', 31]);
  await tap('.alc-find input'); await p.type('kiel'); await sleep(150); w.same('searching', (await b.names()).length, 2); w.same('back ends it, and then there is nothing left', [await back(), (await b.names()).length, await back()], [true, 31, false]);
  await p.js(`page.app.remove([page.app.list.ids[0]])`); await sleep(250); w.check('the message is wide enough, and leaves the plus free', await p.js(`(()=>{const t=document.querySelector('.toast').getBoundingClientRect(),n=document.querySelector('.alc-new').getBoundingClientRect();return t.height<60&&t.left>=8&&t.right<=404&&t.bottom<=n.top})()`)); await b.button('Undo');
  for (const [x, y] of [[360, 640], [412, 915], [915, 412]]) { await p.size(x, y, true); await sleep(200); w.same(`${x} by ${y}: everything fits`, await p.js(`[...document.querySelectorAll('.alc *')].filter((e)=>{const r=e.getBoundingClientRect();return r.width&&getComputedStyle(e).visibility==='visible'&&(r.right>innerWidth+1||r.left<-1)}).map((e)=>e.className)`), []); }
  await b.fresh(); w.check('nothing about dropping files', !/drop/.test(await b.text('.alc-none')));
});
