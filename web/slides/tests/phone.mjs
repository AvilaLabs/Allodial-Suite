// A phone: everything fits, a finger selects, writes, moves and swipes, and nothing moves by scrolling.
import { live, sleep } from './live.mjs';
live('phone', 7706, async (w) => {
  const p = await w.window({ width: 390, height: 844, phone: true, dark: true }), { check } = w;
  await p.c('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type, at) => p.c('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  const tap = async (q) => { const a = Array.isArray(q) ? q : await p.pos(q); if (!a) throw new Error('not there: ' + q); await touch('touchStart', a); await touch('touchEnd'); await sleep(260); };
  const swipe = async (a, b) => { await touch('touchStart', a); for (let i = 1; i <= 6; i++) await touch('touchMove', [a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6]); await touch('touchEnd'); await sleep(420); };
  const inside = (q) => p.js(`(()=>{const e=document.querySelector(${JSON.stringify(q)});if(!e)return 'none';const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&r.height>60||[r.left,r.top,r.right,r.bottom]})()`);
  await p.open('Slides.format.read(Slides.sample())'); await sleep(200);
  check('nothing is wider than the window', await p.js('document.documentElement.scrollWidth') === 390); check('the slide is as wide as it can be', await p.js(`document.querySelector('.sl-page').offsetWidth`) > 355);
  await p.js(`Slides.now().go(Slides.now().deck.slides[2].id)`); await sleep(100);
  await tap(await p.on(345, 354)); check('a finger selects', await p.get('d.sel.length') === 1 && !await p.get('!!d.writer'), await p.get('d.sel')); await p.shot('phone-picked');
  const was = await p.get('d.objects[0].box'), a = await p.on(345, 354); await swipe(a, [a[0] + 30, a[1] + 20]); const now = await p.get('d.objects[0].box'); check('and moves what is selected', now[0] > was[0] + 40 && now[1] > was[1] + 20, [was, now]);
  await tap([a[0] + 30, a[1] + 20]); check('tapping again writes', await p.get('!!d.writer')); await p.type('Yes '); check('the letters arrive', /Yes /.test(await p.js('Slides.text(Slides.format.write(Slides.now().deck))'))); await p.shot('phone-writes'); await p.key('Escape'); await p.key('Escape'); await sleep(250);
  for (const [n, q] of [['theme', '.sl-side'], ['motion', '.sl-side'], ['layout', '.sl-pop'], ['more', '.sl-pop'], ['ground', '.sl-pop'], ['shape', '.sl-pop'], ['search', '.sl-find']]) {
    await p.js(`document.querySelector('[data-do=${n}]').scrollIntoView({inline:'center'})`); await sleep(60); await tap(`[data-do=${n}]`); const v = await inside(q); check(`${n} is all on the screen`, v === true || (n === 'search' && v !== 'none' && v[2] <= 391), v); await p.shot('phone-' + n);
    await p.key('Escape'); await p.js(`document.querySelector('.sl-side button[aria-label=Close]')?.click()`); await sleep(250);
  }
  const place = JSON.stringify(await p.js(`Slides.now().deck.slides.map(s=>s.id)`)); await swipe([300, 750], [100, 750]); check('swiping over the slides only scrolls', JSON.stringify(await p.js(`Slides.now().deck.slides.map(s=>s.id)`)) === place && await p.js(`document.querySelector('.sl-list').scrollLeft`) > 50, await p.js(`document.querySelector('.sl-list').scrollLeft`));
  await tap('[data-do=show]'); await sleep(400); const at = () => p.js(`(()=>{const s=Slides.now().around.showing;return s&&[s.i,s.n].join()})()`), from = await at(); check('it presents', !!from); await p.shot('phone-show');
  await swipe([300, 300], [80, 300]); const next = await at(); check('a swipe goes on', next !== from, [from, next]); await swipe([80, 300], [300, 300]); check('and back', await at() === from, await at()); await p.key('Escape');
});
