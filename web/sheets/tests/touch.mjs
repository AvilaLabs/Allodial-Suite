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
  await slide([200, 600], [200, 300]); w.check('a finger scrolls', await p.js(`${V}.grid.y>150`)); w.same('and selects nothing', await s.sel(), 'B8 B8'); await p.js(`${V}.grid.scrollTo(0,0)`); await sleep(80);
  const [x, y] = await s.at('B8', 1, 1); await slide([x - 1, y - 1], await s.at('C10')); w.same('the handle takes more', await s.sel(), 'B8 B8:C10');
  await tap(await s.at('B12')); await tap(await s.at('B12')); w.same('a second tap opens it', await p.js(`!!${V}.editing`), true); await p.type('0'); await tap(await s.at('B14')); w.same('and a tap elsewhere keeps it', [await s.val('B12'), await s.sel()], [42750, 'B14 B14']);
  await tap(await s.at('B15'), 700); w.same('staying opens the menu and does nothing else', await p.js(`[!!document.querySelector('.als-menu'),${V}.undos.length]`), [true, 1]); await s.menu('Insert row above'); await sleep(60); w.same('which works', await p.js(`${V}.undos.length`), 2);
  w.check('nothing is wider than the screen', await p.js('document.documentElement.scrollWidth<=390'));
  await p.shot('narrow');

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
