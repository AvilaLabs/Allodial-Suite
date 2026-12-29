// A phone in somebody's hand: everything fits, a finger selects, writes, moves and swipes, and Back closes one thing after the other.
import { live, sleep } from './live.mjs';
live('phone', 7706, async (w) => {
  const p = await w.window({ width: 390, height: 844, phone: true, dark: true }), { check } = w;
  const size = (width, height) => p.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true, screenWidth: width, screenHeight: width > height ? 390 : 844 }); // a keyboard takes from the window and not from the screen
  await p.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await size(390, 844); await p.load(); await size(390, 844);
  const touch = (type, ...at) => p.c('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
  const tap = async (q, hold = 0) => { const a = Array.isArray(q) ? q : await p.pos(q); if (!a) throw new Error('not there: ' + q); await touch('touchStart', a); if (hold) await sleep(hold); await touch('touchEnd'); await sleep(280); };
  const swipe = async (a, b, hold = 0) => { await touch('touchStart', a); if (hold) await sleep(hold); for (let i = 1; i <= 8; i++) { await touch('touchMove', [a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8]); if (hold) await sleep(20); } await touch('touchEnd'); await sleep(420); };
  const pinch = async ([x, y], a, b) => { const at = (d) => [[x - d, y], [x + d, y]]; await touch('touchStart', ...at(a)); for (let i = 1; i <= 8; i++) await touch('touchMove', ...at(a + (b - a) * i / 8)); await touch('touchEnd'); await sleep(200); };
  const inside = (q) => p.js(`(()=>{const e=document.querySelector(${JSON.stringify(q)});if(!e)return 'none';const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&r.height>60||[r.left,r.top,r.right,r.bottom]})()`);
  const named = (s, q = '.slides') => p.button(s, q), back = async () => { const v = await p.js('Slides.now().around.handBack()'); await sleep(300); return v; }, line = async (s) => { await tap(await p.pos(named(s, '.sl-pop'))); }, zoom = () => p.get('d.stage.zoom'), at = () => p.get('d.index');
  const small = (q) => p.js(`[...document.querySelectorAll(${JSON.stringify(q + ' button, ' + q + ' input, ' + q + ' select')})].filter(e=>e.offsetParent).map(e=>{const r=e.getBoundingClientRect(),i=parseFloat(getComputedStyle(e,'::before').top)||0;return [e.getAttribute('aria-label')||e.textContent,Math.round(r.width),Math.round(r.height-2*Math.min(0,i))]}).filter(([,a,b])=>a<38||b<40)`);

  await p.open('Slides.format.read(Slides.sample())'); await sleep(300);
  check('nothing is wider than the window', await p.js('document.documentElement.scrollWidth') === 390); check('the slide is as wide as it can be', await p.js(`document.querySelector('.sl-page').offsetWidth`) > 355);
  check('the bar fits without scrolling', await p.js(`(()=>{const b=document.querySelector('.sl-bar');return b.scrollWidth<=b.clientWidth&&[...b.children].filter(e=>e.offsetParent).length})()`) === 7); check('and a finger can hit all of it', (await small('.sl-bar')).length === 0, await small('.sl-bar'));

  const page = await p.pos('.sl-page');
  await swipe([300, page[1]], [90, page[1] + 8]); check('a swipe over the slide goes to the next one', await at() === 1, await at()); await swipe([90, page[1]], [300, page[1]]); check('and back', await at() === 0);
  await swipe([200, page[1] - 60], [190, page[1] + 90]); check('up and down changes nothing', await at() === 0);
  await pinch(page, 60, 130); const z = await zoom(); check('two fingers zoom', z > 0.6, z);
  await swipe([300, page[1]], [90, page[1]]); check('and then one finger moves the slide and stays on it', await at() === 0 && await p.js(`document.querySelector('.sl-area').scrollLeft`) > 100);
  check('Back shows the whole slide', await back() && await zoom() === 0);

  await p.js(`Slides.now().go(Slides.now().deck.slides[2].id)`); await sleep(200);
  await tap(await p.on(345, 354)); check('a finger selects', await p.get('d.sel.length') === 1 && !await p.get('!!d.writer'), await p.get('d.sel')); await p.shot('phone-picked');
  const was = await p.get('d.objects[0].box'), a = await p.on(345, 354); await swipe(a, [a[0] + 30, a[1] + 20]); const now = await p.get('d.objects[0].box'); check('and moves what is selected', now[0] > was[0] + 40 && now[1] > was[1] + 20, [was, now]);
  await tap([a[0] + 30, a[1] + 20]); check('tapping again writes', await p.get('!!d.writer')); await sleep(250); await size(390, 500); await sleep(300);
  check('and the text gets large enough to read', await p.js(`(()=>{const e=document.querySelector('.sl-writes .sl-p');return parseFloat(getComputedStyle(e).fontSize)*Slides.now().stage.z})()`) >= 12);
  await p.type('Yes '); check('the letters arrive', /Yes /.test(await p.js('Slides.text(Slides.format.write(Slides.now().deck))'))); await p.shot('phone-writes');
  check('the cursor is in sight', await p.js(`(()=>{const r=getSelection().getRangeAt(0).getBoundingClientRect(),a=document.querySelector('.sl-area').getBoundingClientRect();return r.top>=a.top&&r.bottom<=a.bottom&&r.left>=a.left&&r.left<=a.right})()`));
  await tap('[data-do=looks],[data-do=look]'); check('how it looks opens where the keyboard was', await p.js(`document.querySelector('.sl-writes').inputMode`) === 'none' && await p.get('!!d.writer')); await size(390, 844); await sleep(200);
  await p.js('Slides.now().writer.selectAll()'); await tap(await p.pos(named('Bold', '.sl-side'))); check('bold works there', await p.get('d.around.now().bold') == 1); check('its buttons are large enough', (await small('.sl-side')).length === 0, await small('.sl-side')); await p.shot('phone-looks');
  await back(); check('Back closes it and the text goes on', !await p.get('!!d.around.side') && await p.get('!!d.writer') && await p.js(`document.activeElement.classList.contains('sl-writes')&&document.activeElement.inputMode===''`));
  await back(); check('then it stops writing', !await p.get('!!d.writer') && await p.get('d.sel.length') === 1); await sleep(200); check('and shows the whole slide', await zoom() === 0); await back(); check('then nothing is selected', await p.get('d.sel.length') === 0); check('and then Back is for others', await back() === false);

  for (const [n, q] of [['insert', '.sl-pop'], ['slide', '.sl-pop'], ['more', '.sl-pop']]) { await tap(`[data-do=${n}]`); check(`${n} is all on the screen`, await inside(q) === true, await inside(q)); check(`${n} has lines for a finger`, (await small(q)).length === 0, await small(q)); await p.shot('phone-' + n); await tap([200, 100]); check(`a tap beside ${n} only closes it`, !await p.js(`!!document.querySelector('.sl-pop')`) && await p.get('d.sel.length') === 0); }
  for (const n of ['theme', 'motion']) { await p.js(`Slides.now().around.panel('${n}')`); await sleep(300); check(`${n} leaves the slide in sight`, await inside('.sl-side') === true && await inside('.sl-page') === true, [await inside('.sl-side'), await inside('.sl-page')]); await p.shot('phone-' + n); await back(); }
  const count = () => p.get('s.objects.length'), n0 = await count(); await tap('[data-do=insert]'); await line('Shape'); await p.shot('phone-shapes'); await tap('.sl-shapes button'); check('a shape comes in the middle, selected', await count() === n0 + 1 && await p.get('d.sel.length') === 1);
  await tap(await p.pos(named('More', '.sl-bar'))); await line('Select more'); await tap(await p.on(345 + 80, 354 + 50)); check('more can be selected by tapping', await p.get('d.sel.length') === 2, await p.get('d.sel')); await tap('[data-do=done]'); check('and Done ends that', await p.get('d.sel.length') === 0 && !await p.get('d.stage.adding'));
  await tap('[data-do=insert]'); await line('Table'); await tap(await p.pos(named('Rows: more', '.sl-pop'))); await tap(await p.pos(named('Insert table', '.sl-pop'))); check('a table has as many rows as asked for', await p.get(`d.objects[0].table.rows.length`) === 4); while (await p.get('d.sel.length')) await back();
  await tap('[data-do=undo]'); check('undo', await count() === n0 + 1);

  const order = () => p.js(`Slides.now().deck.slides.map(s=>s.id).join()`), place = await order(), strip = await p.pos('.sl-list');
  await swipe([260, strip[1]], [100, strip[1]]); check('swiping over the slides only scrolls', await order() === place && await p.js(`document.querySelector('.sl-list').scrollLeft`) > 50); await p.js(`document.querySelector('.sl-list').scrollLeft=0`); await sleep(100);
  const leaf = (i) => p.pos(`.sl-list .leaf:nth-child(${i})`), one = await leaf(1), two = await leaf(2);
  await swipe(one, [two[0] + 45, two[1]], 460); check('a slide that is held can be put elsewhere', (await order()).split(',')[1] === place.split(',')[0], await order()); check('and that opens nothing', !await p.js(`!!document.querySelector('.sl-pop')`)); await tap('[data-do=undo]'); check('undo puts it back', await order() === place);
  await tap(await leaf(2), 560); check('holding it still tells what can be done', await inside('.sl-pop') === true && await p.get('d.picked.length') === 1); await p.shot('phone-leaf'); await line('Duplicate'); check('and that works', (await order()).split(',').length === place.split(',').length + 1);
  await tap('.sl-fresh'); check('a new slide asks for its layout', await inside('.sl-pop') === true); await p.shot('phone-layouts'); await tap('.sl-layouts button'); check('and comes', (await order()).split(',').length === place.split(',').length + 2);

  await tap('[data-do=more]'); await line('Find and replace'); await p.type('a'); await size(390, 500); await sleep(300); check('finding says how many there are', /\d+ of \d/.test(await p.js(`document.querySelector('.sl-find').textContent`)), await p.js(`document.querySelector('.sl-find').textContent`)); check('and covers nothing of the slide', await p.js(`document.querySelector('.sl-find').getBoundingClientRect().bottom<=document.querySelector('.sl-page').getBoundingClientRect().top+1`)); await p.shot('phone-search'); await size(390, 844); await back(); check('Back closes it', !await p.js(`!!document.querySelector('.sl-find')`));

  await size(844, 390); await sleep(300); check('on its side the slide has nearly all of the height', await p.js(`document.querySelector('.sl-page').offsetHeight`) > 220, await p.js(`document.querySelector('.sl-page').offsetHeight`)); check('and the bar fits there too', await p.js(`(()=>{const b=document.querySelector('.sl-bar');return b.scrollHeight<=b.clientHeight+1})()`)); await p.shot('phone-side'); await size(390, 844); await sleep(200);

  await tap('[data-do=show]'); await sleep(400); const shown = () => p.js(`(()=>{const s=Slides.now().around.showing;return s&&[s.i,s.n].join()})()`), from = await shown(); check('it presents', !!from); await p.shot('phone-show');
  await swipe([300, 300], [80, 300]); const next = await shown(); check('a swipe goes on', next !== from, [from, next]); await swipe([80, 300], [300, 300]); check('and back', await shown() === from, await shown()); await p.key('Escape');
});
