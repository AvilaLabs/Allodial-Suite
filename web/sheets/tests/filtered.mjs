// A filter in the page, and edits by key, mouse and menu that leave the rows alone it hides. filter.mjs has the other kinds of edits.
import { live, cells, sleep } from './live.mjs';
await live('filtered', 7556, async (w) => {
  const p = await w.window(), s = cells(p), { V } = s, S = 'page.now.program.sheet';
  await sleep(300); await p.js('page.shown');
  const rows = 'No\tKind\tCost\tText\n' + [1, 2, 3, 4, 5, 6, 7].map((i) => `${i}\t${i % 2 ? 'X' : 'Y'}\t${i}\ta  ${i}, b`).join('\n');
  const col = (c, a = 2, b = 9) => s.vals(Array.from({ length: b - a + 1 }, (_, i) => `${c}${a + i}`).join(' ')), select = async (a, b) => { await s.go(a); await p.click(await s.at(b), { modifiers: 8 }); };
  const say = () => p.js(`[...document.querySelectorAll('.toast, [class*=toast]')].map((e)=>e.textContent).join(' | ')`), press = (text) => p.js(`(()=>{const b=[...document.querySelectorAll('dialog[open] button')].find((b)=>b.textContent.trim().startsWith(${JSON.stringify(text)}));if(!b)throw new Error('no button');b.click()})()`);
  const file = () => p.js(`new TextDecoder().decode(${V}.book.bytes())`), count = () => p.js(`${V}.undos.length`);
  await s.fresh(); await s.go('A1'); await s.paste(null, rows); await sleep(80); await s.button('Filter and views'); await s.menu('Filter'); await sleep(80);
  const o = await p.js(`(()=>{const g=${V}.grid,b=g.buttons.find((x)=>x.c===1),r=g.el.getBoundingClientRect();return [r.left+b.x+9,r.top+b.y+9]})()`); await p.click(o); await sleep(50);
  await p.js(`[...document.querySelectorAll('.als-values label')].find((l)=>l.textContent.startsWith('Y')).click()`); await p.click('.als-filter .solid'); await sleep(80);
  w.same('the filter hides every other row', await p.js(`[1,2,3,4,5,6,7].map((r)=>${V}.sheet.hidden(r))`), [0, 2, 0, 2, 0, 2, 0]);
  const was = await file(), from = await count();
  /** Does something, looks, and takes it back with Ctrl+Z. */
  const one = async (n, go, look, want) => { await go(); await sleep(60); w.same(n, await look(), want); for (let i = 0; i < 9 && (await count()) > from; i++) await p.key('z', 2); w.check(`${n}, undone`, (await file()) === was); };
  const C = () => col('C');

  await one('four lines go into the four rows that are seen', async () => { await s.go('C2'); await s.paste(null, 'p\nq\nr\ns'); }, C, ['p', 2, 'q', 4, 'r', 6, 's', null]);
  await one('one cell pasted over all', async () => { await s.go('A8'); await s.copy(); const [h, t] = await p.js('window.got'); await select('C2', 'C8'); await s.paste(h, t); }, C, [7, 2, 7, 4, 7, 6, 7, null]);
  await one('a table from another program', async () => { await s.go('C2'); await s.paste('<table><tr><td>k</td></tr><tr><td>l</td></tr></table>', 'k\nl'); }, C, ['k', 2, 'l', 4, 5, 6, 7, null]);
  await one('cut and paste', async () => { await select('C2', 'C8'); await s.copy(true); const [h, t] = await p.js('window.got'); w.same('what is cut', t, '1\n3\n5\n7'); await s.go('F2'); await s.paste(h, t); }, async () => [await C(), await col('F', 2, 8)], [[null, 2, null, 4, null, 6, null, null], [1, null, 3, null, 5, null, 7]]);
  await one('Delete', async () => { await select('C2', 'C8'); await p.key('Delete'); }, C, [null, 2, null, 4, null, 6, null, null]);
  await one('Ctrl+D', async () => { await select('C2', 'C8'); await p.key('d', 2); }, C, [1, 2, 1, 4, 1, 6, 1, null]);
  await one('Ctrl+Enter', async () => { await select('C2', 'C8'); await p.type('9'); await p.key('Enter', 2); }, C, [9, 2, 9, 4, 9, 6, 9, null]);
  await one('Ctrl+B', async () => { await select('C2', 'C8'); await p.key('b', 2); }, () => p.js(`[1,2,3,4,5,6,7].map((r)=>+!!Sheets.styleOf(${V}.sheet.styleId(r,2)).bold).join('')`), '1010101');
  await one('the handle', async () => { await s.go('C2'); await p.drag(await s.at('C2', 1, 1), await s.at('C8')); }, C, [1, 2, 1, 4, 1, 6, 1, null]);
  await one('the handle, only the looks', async () => { await s.go('C2'); await p.key('b', 2); await p.drag(await s.at('C2', 1, 1), await s.at('C6')); await p.click('.als-filled'); await s.menu('Only the looks'); }, async () => [await C(), await p.js(`[1,2,3,4,5,6,7].map((r)=>+!!Sheets.styleOf(${V}.sheet.styleId(r,2)).bold).join('')`)], [[1, 2, 3, 4, 5, 6, 7, null], '1010100']);
  await one('cells dragged away', async () => { await select('C2', 'C6'); await p.drag(await s.at('C2', 0, 0.5), await s.at('F4', 0, 0.5)); }, async () => [await C(), await col('F', 2, 8)], [[null, 2, null, 4, null, 6, 7, null], [null, null, 1, null, 3, null, 5]]);
  await one('the menu counts the rows that are seen, and deletes those', async () => { await select('C2', 'C8'); await p.click(await s.at('C4'), { button: 'right' }); await s.menu('Delete 4 rows'); }, () => col('A', 1, 5), ['No', 2, 4, 6, null]);
  await one('Replace all', async () => { await s.go('A1'); await p.key('h', 2); await sleep(60); await p.js(`(()=>{const [a,b]=document.querySelectorAll('.als-find input:not([type=checkbox])');a.value=', b';a.dispatchEvent(new Event('input',{bubbles:true}));b.value='!'})()`); await sleep(200); await p.js(`[...document.querySelectorAll('.als-replace button')].find((b)=>b.textContent==='All').click()`); await sleep(60); const t = await say(); w.check('and says so', t.includes('4 cells changed, but not in the 3 rows that the filter hides'), t); await p.js(`${S}.unfind()`); }, () => col('D', 2, 5), ['a  1!', 'a  2, b', 'a  3!', 'a  4, b']);
  await one('extra spaces', async () => { await select('D2', 'D8'); await p.js(`${S}.trimming()`); const t = await say(); w.check('and says so too', t.includes('4 cells tidied, but not in the 3 rows that the filter hides'), t); }, () => col('D', 2, 5), ['a 1, b', 'a  2, b', 'a 3, b', 'a  4, b']);
  await one('split into columns', async () => { await select('D2', 'D8'); await p.js(`${S}.splitting()`); await sleep(60); await press('Split'); }, async () => [await col('D', 2, 4), await col('E', 2, 5)], [['a  1', 'a  2, b', 'a  3'], ['b', null, 'b', null]]);
  await one('duplicates', async () => { await select('B2', 'B8'); await p.js(`${S}.duplicates()`); await sleep(60); await press('Take them out'); const t = await say(); w.check('and says what is left', t.includes('3 rows taken out, 1 left, but not in the 3 rows'), t); }, () => col('B', 1, 8), ['Kind', 'X', 'Y', null, 'Y', null, 'Y', null]);
  await one('tick boxes', async () => { await select('F2', 'F6'); await p.js(`void(${S}.newCheck({type:'box'}))`); await p.key(' '); }, async () => [await p.js(`[...${V}.sheet.things.checks.values()].flatMap((x)=>x.on.map(Sheets.areaName))`), await col('F', 2, 6)], [['F2', 'F4', 'F6'], [true, null, true, null, true]]);

  // Rows that somebody hid by hand are changed with the others.
  await s.fresh(); await s.put('A1', ['1', '2', '3', '4']); await p.click(await s.head('2')); await p.click(await s.head('3'), { modifiers: 8 }); await p.click(await s.head('3'), { button: 'right' }); await s.menu('Hide them'); await sleep(60); w.same('hidden by hand', await p.js(`[0,1,2,3].map((r)=>${V}.sheet.hidden(r))`), [0, 1, 1, 0]);
  await select('A1', 'A4'); await p.key('Delete'); w.same('Delete goes over them', await col('A', 1, 4), [null, null, null, null]); await p.key('z', 2);
  await select('A1', 'A4'); await s.paste(null, 'a\nb\nc\nd'); w.same('and a paste goes into them', await col('A', 1, 4), ['a', 'b', 'c', 'd']);
});
