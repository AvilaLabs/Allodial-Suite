// A phone in somebody's hand: the bar fits, two fingers zoom to where they are, writing makes the page large, and Back closes one thing after the other.
import { live, sleep } from './live.mjs';
import { start } from './tools.mjs';

live('touch', 7472, async (w) => {
  const p = await start(w), { check, same } = w;
  // A keyboard takes from the window and not from the screen.
  const size = async (width, height) => { const flat = width > 700; await p.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true, screenWidth: flat ? 915 : 412, screenHeight: flat ? 412 : 915 }); await sleep(250); };
  const touch = (type, ...at) => p.c('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
  const tap = async (q, hold = 0, after = 350) => { const a = Array.isArray(q) ? q : await p.pos(q); if (!a) throw new Error('not there: ' + q); await touch('touchStart', a); if (hold) await sleep(hold); await touch('touchEnd'); await sleep(after); };
  const swipe = async (a, b) => { await touch('touchStart', a); for (let i = 1; i <= 8; i++) { await touch('touchMove', [a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8]); await sleep(16); } await touch('touchEnd'); await sleep(400); };
  const pinch = async ([x, y], a, b) => { const at = (d) => [[x - d, y], [x + d, y]]; await touch('touchStart', ...at(a)); for (let i = 1; i <= 10; i++) { await touch('touchMove', ...at(a + (b - a) * i / 10)); await sleep(16); } await touch('touchEnd'); await sleep(400); };
  const app = (s) => p.js(`page.app.${s}`), back = async () => { const v = await p.js('page.now.program.back()'); await sleep(450); return v; }, line = (s) => p.pos(`([...document.querySelectorAll('.alpdf-menu button')].find((e) => e.textContent === ${JSON.stringify(s)}))`);
  const small = (q) => p.js(`[...document.querySelectorAll(${JSON.stringify(`${q} button, ${q} input, ${q} select`)})].filter((e) => e.offsetParent).map((e) => [e.ariaLabel || e.textContent, e.offsetWidth, e.offsetHeight]).filter(([, a, b]) => a < 34 || b < 42)`);
  const near = (a, b, by = 12) => Math.hypot(a[0] - b[0], a[1] - b[1]) < by;
  // The page asks once what it is shown on, so it is loaded again.
  await p.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await size(412, 915); await p.load(); await size(412, 915); await w.until('the page is there again', () => p.js('globalThis.page && page.shown.then(() => page.app.ready_)')); await p.calm();

  check('it knows that this is a phone', await p.js("!!document.querySelector('.alpdf-hand')"));
  same('nothing can be moved sideways', await p.js('[document.documentElement.scrollWidth, page.app.view.el.scrollWidth - page.app.view.el.clientWidth]'), [412, 0]);
  check('the bar fits', await p.js("(() => { const b = document.querySelector('.alpdf-bar'), r = b.getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && r.bottom <= innerHeight && r.height < 60; })()")); same('and a finger can hit all of it', await small('.alpdf-bar'), []);
  same('no keys are named', await p.js("[...document.querySelectorAll('.alpdf-bar button')].filter((e) => /\\(/.test(e.ariaLabel + e.title)).length"), 0);

  // two fingers, and a finger twice
  const fit = await app('view.k'); let a = (await p.word(0, 'notice')).m; await pinch(a, 40, 100); let b = (await p.word(0, 'notice')).m; check('two fingers make it larger', await app('view.k') > fit * 1.8); check('where they are', near(a, b), [a, b]);
  await pinch([200, 400], 150, 30); same('it doesn’t get smaller than the window', await app('view.k'), fit);
  a = (await p.word(0, 'notice')).m; await tap(a, 0, 90); await tap(a); check('tapping twice makes it large', await app('view.k') > fit * 1.8); check('there', near(a, (await p.word(0, 'notice')).m)); await tap(a, 0, 90); await tap(a); same('and twice again brings the page back', await app('view.k'), fit);
  await swipe([200, 700], [215, 420]); check('up and down moves nothing sideways', await app('view.el.scrollTop') > 100 && await app('view.el.scrollLeft') === 0); await p.js('page.app.view.el.scrollTop = 0'); await sleep(200);

  // text
  await tap((await p.word(0, 'covers')).m, 520); same('holding a word marks it', await app('view.copied()'), 'covers'); check('Back takes that away', await back() && await app('view.sel') === null);
  await tap('[data-tool=highlight]'); const { a: from, z: to } = await p.word(0, 'covers the house'); await swipe(from, to); same('wiping highlights', (await p.marks()).map((m) => m.kind), ['highlight']); same('and fingers can hit the colors', await small('.alpdf-props'), []);
  check('Back puts the tool away', await back() && await app('tools.kind') === 'select');

  // writing on the page
  await tap('[data-tool=text]'); await tap([110, 480]); await size(412, 560); await p.type('Paid'); await sleep(700); check('what somebody writes is large enough to read', await p.js("parseFloat(getComputedStyle(document.querySelector('.alpdf-write')).fontSize)") >= 14);
  check('and in sight above the keyboard', await p.js("(() => { const r = document.querySelector('.alpdf-write').getBoundingClientRect(), v = page.app.view.el.getBoundingClientRect(); return r.top >= v.top && r.bottom <= v.bottom && r.left >= 0 && r.right <= innerWidth; })()")); await p.shot('phone writes');
  await tap('.alpdf-dot'); check('the colors come up', await p.js("!!document.querySelector('.alpdf-dye.handsheet')")); await tap('.alpdf-dye button:nth-child(3)'); check('and writing goes on', await p.js("document.activeElement.className === 'alpdf-write'"));
  check('Back ends it', await back() && !await app('tools.write')); await size(412, 915); await sleep(500); same('and the whole page is back', await app('view.k'), fit);
  let m = (await p.marks()).find((q) => q.kind === 'text'); const mid = () => p.spot(0, (m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2); same('it is there', m.text, 'Paid');
  a = await mid(); await tap(a); check('a finger selects it', await app('tools.on?.m.kind') === 'text' && !await app('tools.write')); await swipe(a, [a[0] + 60, a[1] + 40]); const was = m; m = (await p.marks()).find((q) => q.kind === 'text'); check('and moves it', m.rect[0] > was.rect[0] + 60 && m.rect[1] < was.rect[1] - 40 && Math.abs(m.rect[2] - m.rect[0] - was.rect[2] + was.rect[0]) < 2, [was, m]);
  await tap(await mid()); check('tapping it again writes', await p.js("document.activeElement.className === 'alpdf-write'")); await back(); await back(); await sleep(400);
  const field = '.alpdf-field.text'; await tap(field); await sleep(300); check('a field gets large too', await app('view.k') > fit * 1.5 && await p.js("document.activeElement.classList.contains('alpdf-field')")); await p.type('Ann'); check('Back leaves it', await back()); await sleep(500); same('and the page is whole again', await app('view.k'), fit); same('the name stays', await p.js(`document.querySelector('${field}').value`), 'Ann');

  // panels, and pages
  await tap('[aria-label="Put on the page"]'); check('more things come from below', await p.js("(() => { const r = document.querySelector('.handsheet').getBoundingClientRect(); return r.left === 0 && Math.abs(r.bottom - innerHeight) < 2; })()")); await tap(await line('Note')); same('a line is chosen', await app('tools.kind'), 'note'); await back();
  await tap('[aria-label="More"]'); check('Back closes a menu', await back() && !await p.js("document.querySelector('.handsheet')"));
  await p.js('Pdf.inApp = () => true'); await tap('[aria-label="More"]'); check('the app doesn’t offer the browser’s viewer', !/browser/.test(await p.js("document.querySelector('.alpdf-menu').textContent"))); await back();
  await tap('[aria-label="Find"]'); await p.type('house'); await sleep(400); check('finding says how many', /1 of \d/.test(await app('search.say.textContent'))); same('its buttons are large enough', await small('.alpdf-search'), []); check('Back closes it and leaves nothing marked', await back() && await app('search.el.hidden') && await app('view.sel') === null);
  await tap('[aria-label="Pages, contents and notes"]'); await tap('.alpdf-small:nth-child(2)', 480); same('holding a page marks it', await app('side.chosen.size'), 1); await tap('.alpdf-small:nth-child(3)'); same('and tapping marks more', await app('side.chosen.size'), 2); same('what can be done is large enough', await small('.alpdf-acts'), []); await p.shot('phone pages held');
  check('Back lets go of them', await back() && await app('side.open') && await app('side.chosen.size') === 0); await tap('.alpdf-small:nth-child(2)'); check('a tap goes to the page', !await app('side.open') && await app('view.at') === 1);
  check('then Back is for Drive', !await back());

  // the number of the page
  await tap('.alpdf-pill'); await p.type('3'); await tap(await p.pos("([...document.querySelectorAll('dialog[open] button')].at(-1))")); same('the number leads to a page', await app('view.at'), 2);

  // on its side
  await size(915, 412); await p.js('page.app.view.go(0)'); await sleep(200); check('turned, the page is as wide as it can be', await app('view.k') > fit * 1.8); await tap('[data-tool=draw]'); check('and most of the window is for the page', await app('view.el.clientHeight') > 260, await app('view.el.clientHeight'));
  await swipe([300, 200], [450, 260]); check('a finger draws', (await p.marks()).some((q) => q.kind === 'draw')); await tap('.alpdf-undo'); check('and that can be undone right there', !(await p.marks()).some((q) => q.kind === 'draw')); await p.shot('phone turned');
});
