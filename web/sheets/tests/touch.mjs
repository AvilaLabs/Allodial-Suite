// The sheet by finger, on a narrow screen, and the page of its own. node web/sheets/tests/touch.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { cells, live, sleep, WEB } from './live.mjs';

await live('touch', 7553, async (w) => {
  const p = await w.window('sheets/'), s = cells(p), { V } = s;
  await w.until('it opens', () => p.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)'));
  await p.c('Emulation.setTouchEmulationEnabled', { enabled: true }); await p.size(390, 780, true); await sleep(200);
  const T = (type, x, y) => p.c('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] }), tap = async (at, hold = 20) => { await T('touchStart', ...at); await sleep(hold); await T('touchEnd'); await sleep(320); };
  const slide = async (a, b) => { await T('touchStart', ...a); for (let i = 1; i <= 12; i++) { await T('touchMove', a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12); await sleep(16); } await T('touchEnd'); await sleep(250); };
  await tap(await s.at('B8')); w.same('a tap selects', await s.sel(), 'B8 B8');
  await slide([200, 600], [200, 300]); w.check('a finger scrolls', await p.js(`${V}.grid.y>150`)); w.same('and selects nothing', await s.sel(), 'B8 B8'); await sleep(400); await p.js(`${V}.grid.scrollTo(0,0)`); await sleep(200);
  const [x, y] = await s.at('B8', 1, 1); await slide([x - 1, y - 1], await s.at('C10')); w.same('the handle takes more', await s.sel(), 'B8 B8:C10');
  await tap(await s.at('B12')); await tap(await s.at('B12')); w.same('a second tap opens it', await p.js(`!!${V}.editing`), true); await p.type('0'); await tap(await s.at('B14')); w.same('and a tap elsewhere keeps it', [await s.val('B12'), await s.sel()], [42750, 'B14 B14']);
  await tap(await s.at('B15'), 700); w.same('staying opens the menu and does nothing else', await p.js(`[!!document.querySelector('.als-menu'),${V}.undos.length]`), [true, 1]); await s.menu('Insert row above'); await sleep(60); w.same('which works', await p.js(`${V}.undos.length`), 2);
  w.check('nothing is wider than the screen', await p.js('document.documentElement.scrollWidth<=390'));
  await p.shot('narrow');

  // A phone in a hand. The keyboard is a window that gets lower.
  {
    const p = await w.window('sheets/'), s = cells(p), { V } = s, phone = async (x, y) => { await p.c('Emulation.setDeviceMetricsOverride', { width: x, height: y, deviceScaleFactor: 1, mobile: true, screenWidth: x, screenHeight: Math.max(y, x > y ? 412 : 915) }); await sleep(200); };
    const T = (type, ...at) => p.c('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y]) => ({ x, y })) }), tap = async (at, hold = 20) => { await T('touchStart', at); await sleep(hold); await T('touchEnd'); await sleep(300); };
    const slide = async (a, b) => { await T('touchStart', a); for (let i = 1; i <= 12; i++) { await T('touchMove', [a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12]); await sleep(16); } await T('touchEnd'); await sleep(300); };
    const press = async (n) => { const at = await p.js(`(()=>{const e=[...document.querySelectorAll('.als button,.als-popup button,.als-box button')].find((b)=>b.getClientRects().length&&(b.getAttribute('aria-label')||b.textContent).startsWith(${JSON.stringify(n)}));if(!e)return null;if(e.closest('.als-popup,.als-side,.als-box'))e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); if (!at) throw new Error('not there: ' + n); await tap(at); };
    const small = (q) => p.js(`[...document.querySelectorAll('${q} :is(button,input,textarea,select)')].filter((e)=>{const r=e.getBoundingClientRect();return r.width&&!e.closest('.als-colours,.als-cell')&&e.type!=='checkbox'&&!e.matches('.als-pill,.als-colour')&&(r.height<43.5||r.width<39.5)}).map((e)=>(e.getAttribute('aria-label')||e.textContent)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height))`), keyboard = () => p.js(`document.activeElement.matches('input,textarea')&&document.activeElement.inputMode!=='none'`), back = () => p.js(`page.now.program.back()`);
    await p.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await phone(412, 915); await p.load('sheets/'); await phone(412, 915); await w.until('it opens on a phone', () => p.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)'));
    w.check('it knows', await p.js(`!!document.querySelector('.als-hand')`)); w.check('no keyboard at first', !await keyboard());
    for (const [x, y] of [[412, 915], [360, 640], [915, 412]]) { await phone(x, y); w.same(`everything can be touched at ${x}`, await small('.als'), []); w.check(`and is on the screen at ${x}`, await p.js(`[...document.querySelectorAll('.als-tools .als-tool')].filter((e)=>e.offsetWidth).every((e)=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})&&document.documentElement.scrollWidth<=innerWidth`)); w.check(`with room for the cells at ${x}`, await p.js(`${V}.grid.h>innerHeight*.45`), await p.js(`${V}.grid.h`)); }
    await phone(412, 915);
    await tap(await s.at('B8')); w.same('a tap selects', await s.sel(), 'B8 B8'); w.check('and brings no keyboard', !await keyboard());
    await slide(await s.at('B8', 1, 1), await s.at('C10')); w.same('one handle takes more', await s.sel(), 'B8 B8:C10'); await slide(await s.at('B8', 0, 0), await s.at('A6')); w.same('and so does the other', await s.sel(), 'B8 A6:C10'); await p.shot('hand-selected');
    await tap(await s.at('B8')); await slide(await s.at('B8'), [(await s.at('B8'))[0], (await s.at('B8'))[1] - 150]); w.same('scrolling selects nothing', await s.sel(), 'B8 B8'); w.same('and doesn’t go sideways', await p.js(`${V}.grid.x`), 0); await p.js(`${V}.grid.scrollTo(0,0)`); await sleep(400);
    await p.js(`${V}.pick(39,1)`); await sleep(50); await tap(await s.at('B40')); await phone(412, 520); w.check('a second tap types', await keyboard()); w.same('above the keyboard', await p.js(`document.activeElement.getAttribute('aria-label')`), 'Formula'); w.check('and the cell stays in sight', await p.js(`(()=>{const g=${V}.grid,b=g.box({r1:39,r2:39,c1:1,c2:1});return b.y>=g.headH-1&&b.y+b.h<=g.h+1})()`));
    await p.type('=B5+'); { let h = -1, n; while ((n = await p.js(`${V}.grid.h`)) !== h) { h = n; await sleep(250); } } await p.js(`${V}.grid.see(4,1)`); await sleep(80); await tap(await s.at('B6')); w.same('a cell goes into the formula', await p.js(`${V}.editing.text`), '=B5+B6'); await p.key('Enter'); await sleep(100); w.check('Enter goes to the next cell and the keyboard stays', await keyboard() && await p.js(`${V}.at.r===40&&!!${V}.editing`)); w.same('it adds up', await s.val('B40'), await p.js(`(()=>{const v=${V};return v.book.read(v.sheet,4,1)+v.book.read(v.sheet,5,1)})()`));
    w.check('Back stops typing', await back() && !await p.js(`!!${V}.editing`)); w.check('and takes the keyboard away', !await keyboard()); w.check('then there is nothing to close', !await back()); await phone(412, 915);
    await press('How the cells look'); w.same('how cells look can be touched', await small('.als-side'), []); await press('Bold'); w.check('bold', (await s.look('B41')).bold); await press('Fill color'); const fresh = await p.js(`(()=>{const r=document.querySelector('.als-popup').getBoundingClientRect();return [r.left,Math.round(r.bottom),r.width]})()`); w.same('a panel at the lower edge', fresh, [0, 915, 412]); await p.shot('hand-colors'); await tap(await p.pos('.als-colours > div:nth-child(5) .als-colour:nth-child(3)')); w.check('a color', !!(await s.look('B41')).fill); w.check('Back closes the panel', await back() && await p.js(`page.now.program.sheet.side.hidden`));
    await press('Undo'); await press('Undo'); w.check('undo', !(await s.look('B41')).bold && !(await s.look('B41')).fill);
    await p.js(`${V}.grid.scrollTo(0,0)`); await tap(await s.at('B4'), 700); w.check('staying opens the menu', await p.js(`!!document.querySelector('.als-menu')`)); w.same('which can be touched', await small('.als-popup'), []); w.check('and names no keys', await p.js(`[...document.querySelectorAll('.als-menu kbd')].every((e)=>!e.offsetWidth)`)); await tap([200, 120]); w.check('a tap beside it closes it', !await p.js(`!!document.querySelector('.als-menu')`)); w.same('and does nothing else', await s.sel(), 'B4 B4');
    await tap(await s.head('B')); const width = await p.js(`${V}.sheet.C.sizeAt(1)`), edge = await s.at('B2', 1); await slide([edge[0], (await s.head('B'))[1]], [edge[0] + 40, (await s.head('B'))[1]]); w.same('a column gets wider by its heading', await p.js(`${V}.sheet.C.sizeAt(1)`), width + 40);
    const mid = await s.at('B6'); await T('touchStart', [mid[0] - 40, mid[1]], [mid[0] + 40, mid[1]]); for (let i = 1; i <= 10; i++) { await T('touchMove', [mid[0] - 40 - i * 4, mid[1]], [mid[0] + 40 + i * 4, mid[1]]); await sleep(16); } await T('touchEnd'); await sleep(700); w.same('two fingers make it larger, and open no menu', await p.js(`[${V}.grid.zoom,!!document.querySelector('.als-menu')]`), [2, false]); await p.js(`${V}.grid.setZoom(1);${V}.grid.scrollTo(0,0)`);
    await tap(await s.at('B5')); await press('Put something in'); await press('Chart'); await sleep(200); const chart = `(()=>{const c=[...${V}.sheet.charts.values()].at(-1);return JSON.stringify(c.at)})()`, was = await p.js(chart); await p.js(`document.activeElement.blur()`); const box = await p.pos('.als-chart:last-child'), y0 = await p.js(`${V}.grid.y`); await slide(box, [box[0], box[1] - 120]); w.check('a finger on a chart scrolls', await p.js(`${V}.grid.y`) > y0 + 60); w.same('and leaves the chart where it is', await p.js(chart), was);
    await press('More'); await press('Find and replace'); await p.type('Coffee'); await sleep(250); w.same('finding can be touched', await small('.als-find'), []); w.check('and finds', /^1 of/.test(await p.js(`document.querySelector('.als-count').textContent`))); w.check('Back closes it', await back() && !await p.js(`!!document.querySelector('.als-find')`));
    await s.fresh(); w.check('an empty sheet hides none of its cells', await p.js(`(()=>{const a=document.querySelector('.als-hello').getBoundingClientRect(),b=document.querySelector('.als-grid').getBoundingClientRect();return a.top>=b.bottom-1})()`)); await p.shot('hand-empty');

    // A tablet keeps what a computer has, with room for fingers.
    await p.c('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: true, screenWidth: 1180, screenHeight: 820 }); await p.load('sheets/'); await w.until('it opens on a tablet', () => p.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)')); w.check('with the bar at the top', await p.js(`!document.querySelector('.als-hand')&&document.querySelector('.als-tools').getBoundingClientRect().top<120&&document.querySelector('.als-tool').offsetHeight===44`));
  }

  // Files from this computer and back
  await p.c('Emulation.setTouchEmulationEnabled', { enabled: false }); await p.size(1300, 800); await sleep(100);
  const files = () => readdirSync(w.dir).filter((f) => /\.(alsheet|xlsx|csv)$/.test(f)).sort();
  for (const kind of ['As an Allodial sheet', 'For Excel', 'This sheet as text']) { await s.button('Save'); await s.menu(kind); await sleep(250); }
  await w.until('three files came', () => files().length === 3); w.same('their names', files(), ['The corner bakery.alsheet', 'The corner bakery.csv', 'The corner bakery.xlsx']);
  w.check('the text', readFileSync(`${w.dir}/The corner bakery.csv`, 'utf8').includes('Month,Bread,Coffee,Cakes,Total'));
  const want = await p.js(`(()=>{const b=${V}.book;return b.sheets.map((t)=>[t.name,t.used(true),b.read(t,5,1),t.charts.size])})()`);
  for (const f of ['The corner bakery.xlsx', 'The corner bakery.alsheet']) {
    await p.js(`page.show(Sheets.blank(),'x')`); const { root } = await p.c('DOM.getDocument'), { nodeId } = await p.c('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
    await p.c('DOM.setFileInputFiles', { nodeId, files: [`${w.dir}/${f}`] }); await w.until(`${f} opens again`, () => p.js(`document.title==='The corner bakery'&&${V}.book.sheets.length===3`));
    w.same('and holds the same', await p.js(`(()=>{const b=${V}.book;b.run();return b.sheets.map((t)=>[t.name,t.used(true),b.read(t,5,1),t.charts.size])})()`), want);
  }

  // Opened as a file, without any server
  const own = await w.window('file://' + WEB + '/sheets/index.html'); await own.load('file://' + WEB + '/sheets/index.html');
  await w.until('it works as a file', () => own.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)')); const so = cells(own); await so.put('H30', ['=1+1']); w.same('and works things out', await so.val('H30'), 2);
});
