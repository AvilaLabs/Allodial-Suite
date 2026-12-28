// The cells, by keyboard and mouse. node web/sheets/tests/grid.mjs
import { cells, live, sleep } from './live.mjs';

await live('grid', 7551, async (w) => {
  const p = await w.window('sheets/'), s = cells(p), { V } = s;
  await w.until('it opens', () => p.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)'));
  await s.fresh();

  // typing
  await s.go('B2'); await p.keys('12'); await p.key('Tab'); await p.type('3.5'); await p.key('Tab'); await p.type('50%'); await p.key('Enter');
  w.same('Enter goes back under where Tab began', await s.sel(), 'B3 B3');
  await p.type('2026-12-28'); await p.key('Enter'); await p.type('hello'); await p.key('ArrowRight');
  w.same('what was typed', await s.vals('B2 C2 D2 B3 B4'), [12, 3.5, 0.5, 46384, 'hello']);
  w.same('formats come along', [(await s.look('D2')).format, (await s.look('B3')).format], ['0%', 'yyyy-mm-dd']);
  await s.go('B2'); await p.key('F2'); await p.key('ArrowLeft'); await p.key('9'); await p.key('Enter');
  w.same('F2 edits what is there', await s.val('B2'), 192);
  await s.go('B2'); await p.key('7'); await p.key('Escape'); w.same('Escape leaves it', await s.val('B2'), 192);
  await s.go('B4', { times: 2 }); await p.type(' you'); await p.key('Enter'); w.same('a double click edits', await s.val('B4'), 'hello you');
  await s.go('F2'); await p.type('a'); await p.key('Enter', 1); await p.type('b'); await p.key('Enter');
  w.same('Alt+Enter', await s.val('F2'), 'a\nb'); w.check('the row grew', await p.js(`${V}.sheet.R.sizeAt(1)>=40`));
  await p.key('z', 2); await p.key('z', 2); w.same('undo twice', await s.vals('F2 B4'), [null, 'hello']);
  await p.key('y', 2); w.same('redo', await s.val('B4'), 'hello you');
  await s.go('B4'); await p.key('Delete'); w.same('Delete', await s.val('B4'), null);
  await s.go('H1'); await p.type("'007"); await p.key('Enter'); await p.type("'=x"); await p.key('Enter'); w.same('text by a mark', await s.vals('H1 H2'), ['007', '=x']);
  await s.go('H1'); await p.key('F2'); await p.key('Enter'); w.same('and it stays text', await s.val('H1'), '007');

  // selecting and moving
  await s.fresh(); await s.put('B2', ['1', '2', '3', '4']); await s.put('C2', ['10', '20', '30', '40']);
  await s.go('B2'); await p.key('ArrowDown', 2); w.same('Ctrl+down', await s.sel(), 'B5 B5');
  await p.key('ArrowRight', 10); await p.key('ArrowUp', 10); w.same('Ctrl+Shift', await s.sel(), 'B5 B2:C5');
  await sleep(120); w.check('the sum below', (await p.js(`document.querySelector('.als-sums').textContent`)).includes('Sum 110'), await p.js(`document.querySelector('.als-sums').textContent`));
  await p.key('Home', 2); w.same('Ctrl+Home', await s.sel(), 'A1 A1'); await p.key('End', 2); w.same('Ctrl+End', await s.sel(), 'C5 C5');
  await p.key('a', 2); w.same('Ctrl+A takes what is around', await s.sel(), 'C5 B2:C5'); await p.key('a', 2); w.same('and then all', await s.sel(), 'C5 All');
  await s.go('B2'); await p.key(' ', 2); w.same('Ctrl+Space', await s.sel(), 'B2 B:B'); await p.key('ArrowRight', 8); w.same('more columns', await s.sel(), 'B2 B:C');
  await p.drag(await s.at('B2'), await s.at('C3')); w.same('dragging', await s.sel(), 'B2 B2:C3'); await p.click(await s.at('E5'), { modifiers: 2 }); w.same('Ctrl and a click', await s.sel(), 'E5 B2:C3,E5');
  await p.click(await s.head('C')); w.same('a heading', await s.sel(), 'C1 C:C'); await p.drag(await s.head('2'), await s.head('4')); w.same('rows', await s.sel(), 'A2 2:4');
  await p.drag(await s.at('B2'), await s.at('C3')); await p.key('Tab'); await p.key('Tab'); w.same('Tab goes around in it', await s.sel(), 'B3 B2:C3');

  // formulas
  await s.go('E2'); await p.keys('=sum('); await p.drag(await s.at('B2'), await s.at('B5')); w.same('a range by the mouse', await p.js(`${V}.cell.text`), '=sum(B2:B5');
  await p.key('Enter'); w.same('it closes the bracket', [await s.text('E2'), await s.val('E2')], ['=SUM(B2:B5)', 10]);
  await s.go('E3'); await p.key('='); await p.key('ArrowLeft'); await p.key('ArrowLeft'); await p.key('*'); await p.key('ArrowLeft'); await p.key('F4'); w.same('by the arrows, and F4', await p.js(`${V}.cell.text`), '=C3*$D$3');
  await p.key('Enter'); w.same('its value', await s.val('E3'), 0);
  await s.go('E4'); await p.keys('=xl'); await sleep(40); await p.key('Tab'); w.same('Tab takes the function', await p.js(`${V}.cell.text`), '=XLOOKUP('); await p.type('3,B2:B5,C2:C5'); await sleep(30);
  w.same('the value you are at is shown', await p.js(`document.querySelector('.als-words .on').textContent`), 'give back'); await p.key('Enter'); w.same('XLOOKUP', await s.val('E4'), 30);
  await s.go('E5'); await p.type('=1+*2'); await p.key('Enter'); w.check('a broken one says why', await p.js(`!!${V}.editing && document.querySelector('.als-help .als-wrong').textContent.length>5`)); await p.key('Enter'); w.same('and stays as typed the second time', [await s.val('E5'), await p.js(`${V}.editing`)], ['#NAME?', null]);
  await s.go('E5'); await p.key('F2'); w.same('it can be mended', await p.js(`${V}.cell.text`), '=1+*2'); await p.key('Escape');
  await s.go('F2'); await p.type('=SEQUENCE(3)'); await p.key('Enter'); w.same('it fills other cells', await s.vals('F2 F3 F4'), [1, 2, 3]);
  await s.go('G2'); await p.type('=B2'); await p.key('Enter', 2); w.same('Ctrl+Enter', await s.text('G2'), '=B2');
  await p.drag(await s.at('G2'), await s.at('G4')); await p.type('=B2*2'); await p.key('Enter', 2); w.same('Ctrl+Enter fills all of them', [await s.text('G2'), await s.text('G4')], ['=B2*2', '=B4*2']);
  await s.go('B2'); await p.type('100'); await p.key('Enter'); w.same('what depends on it follows', await s.vals('E2 G2'), [109, 200]);
  await s.go('C6'); await p.key('=', 1); await sleep(30); w.same('Alt and =', await p.js(`${V}.cell.text`), '=SUM(C2:C5)'); await p.key('Enter'); w.same('the sum', await s.val('C6'), 100);

  // on another sheet
  await p.click('.als-foot [aria-label="New sheet"]'); await sleep(60); w.same('a new sheet', await p.js(`${V}.sheet.name`), 'Sheet 2');
  await p.key('='); await p.click('.als-tab:nth-child(1)'); await p.click(await s.at('C3')); w.same('a cell of another sheet', await p.js(`${V}.bar.text`), "='Sheet 1'!C3"); await p.key('Enter'); await sleep(40);
  w.same('back where it began', [await p.js(`${V}.sheet.name`), await s.val('A1')], ['Sheet 2', 20]);
  await p.click('.als-tab:nth-child(1)');

  // the handle, copying, moving
  await s.fresh(); await s.put('A1', ['1', '3']); await s.put('B1', ['Mon']); await s.put('C1', ['=A1*10']); await s.put('D1', ['Row 9']);
  const pull = async (a, b, to) => { await p.drag(await s.at(a), await s.at(b)); const [x, y] = await s.at(b, 1, 1); await p.drag([x - 1, y - 1], await s.at(to)); await sleep(40); };
  await pull('A1', 'A2', 'A5'); w.same('a series', await s.vals('A3 A4 A5'), [5, 7, 9]);
  const one = async (a, to) => { await s.go(a); const [x, y] = await s.at(a, 1, 1); await p.drag([x - 1, y - 1], await s.at(to)); await sleep(40); };
  await one('B1', 'B4'); w.same('weekdays', await s.vals('B2 B3 B4'), ['Tue', 'Wed', 'Thu']); await one('C1', 'C5'); w.same('formulas', [await s.text('C5'), await s.val('C5')], ['=A5*10', 90]); await one('D1', 'D3'); w.same('a number at the end', await s.val('D3'), 'Row 11');
  await p.drag(await s.at('C1'), await s.at('C2')); let got = await s.copy(); w.same('copied as text', got[1], '10\n30'); w.check('and as a table', got[0].includes('<td') && got[0].includes('10'));
  await s.go('F1'); await p.js(`(()=>{const d=new DataTransfer();d.setData('text/html',got[0]);d.setData('text/plain',got[1]);document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`); w.same('pasted with its formulas', await s.text('F2'), '=D2*10');
  await p.js(`${V}.clip=null`); await s.go('G1'); await p.js(`(()=>{const d=new DataTransfer();d.setData('text/html',got[0]);d.setData('text/plain',got[1]);document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`); w.same('the same from another window', await s.text('G2'), '=E2*10');
  await s.go('H1'); await s.paste(null, got[1]); w.same('values only', [await s.val('H2'), await s.text('H2')], [30, null]);
  await s.go('A1'); await s.copy(true); await s.go('J3'); await p.js(`(()=>{const d=new DataTransfer();d.setData('text/html',got[0]);d.setData('text/plain',got[1]);document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`);
  w.same('after a cut the formulas follow', [await s.val('A1'), await s.val('J3'), await s.text('C1')], [null, 1, '=J3*10']);
  await p.key('z', 2); w.same('and back', [await s.val('A1'), await s.text('C1')], [1, '=A1*10']);
  await s.go('L1'); await s.paste(null, 'a\tb\n1,234.50\t=1+1\n"x\ny"\t12/31/2026'); w.same('plain text', await s.vals('L1 M1 L2 M2 L3 M3'), ['a', 'b', 1234.5, 2, 'x\ny', 46387]);
  await s.go('L6'); await s.paste(`<html><head><style>.xl65{mso-number-format:"0\\.00%";font-weight:700;color:red;background:#FFFF00;}</style></head><body><table><tr><td class=xl65>12.50%</td><td colspan=2 style="text-align:center">wide</td></tr><tr><td>3</td><td>4</td><td>=5</td></tr></table></body></html>`, 'x');
  w.same('from Excel', [await s.val('L6'), await s.look('L6'), await s.vals('M6 L7')], [0.125, { bold: true, color: '#ff0000', fill: '#ffff00', format: '0.00%' }, ['wide', 3]]); w.check('with its merged cells', await p.js(`${V}.sheet.merged.length===1`));
  await s.go('L10'); await s.paste(`<google-sheets-html-origin><table><tr><td data-sheets-value='{"1":3,"3":0.5}' data-sheets-numberformat='{"1":3,"2":"0%"}'>50%</td><td data-sheets-formula="=R[0]C[-1]*2" data-sheets-value='{"1":3,"3":1}'>1</td></tr></table>`, '50%\t1');
  w.same('from Google Sheets', [await s.val('L10'), (await s.look('L10')).format, await s.text('M10')], [0.5, '0%', '=L10*2']);
  await s.go('L12'); await s.paste('<table><tr><td><img src=x onerror="window.hit=1"><script>window.hit=1</script>ok<b onclick="window.hit=1">!</b></td></tr></table>', 'ok'); await sleep(150); w.same('markup is only words', [await s.val('L12'), await p.js('window.hit')], ['ok!', undefined]);
  await p.drag(await s.at('A1'), await s.at('A2')); const [bx, by] = await s.at('A1', 0.4, 0.06); await p.drag([bx, by], await s.at('E8')); w.same('moved by its edge', await s.vals('A1 E8 E9'), [null, 1, 3]);

  // rows and columns
  await s.fresh(); await s.put('A1', ['Name', 'b', 'c', 'a']); await s.put('B1', ['Size', '2', '3', '1']); await s.put('D1', ['=SUM(B2:B4)']);
  await p.click(await s.head('3'), { button: 'right' }); await s.menu('Insert row above'); w.same('a row goes in', [await s.vals('A2 A3 A4'), await s.text('D1')], [['b', null, 'c'], '=SUM(B2:B5)']);
  await p.click(await s.head('3'), { button: 'right' }); await s.menu('Delete row 3'); w.same('and out', await s.text('D1'), '=SUM(B2:B4)');
  await s.go('A2'); await p.click(await s.at('A2'), { button: 'right' }); await s.menu('Sort A to Z'); w.same('sorted with what is beside it', await s.vals('A1 A2 A3 A4 B2 B3 B4'), ['Name', 'a', 'b', 'c', 1, 2, 3]);
  await s.button('Filter and views'); await s.menu('Filter'); await sleep(60); const f = await p.js(`${V}.grid.buttons.map((b)=>[b.x+9,b.y+9])`); w.same('two buttons', f.length, 2);
  const o = await p.js(`(()=>{const r=${V}.grid.el.getBoundingClientRect();return [r.left,r.top]})()`); await p.click([o[0] + f[0][0], o[1] + f[0][1]]); await p.js(`[...document.querySelectorAll('.als-values label')].find((l)=>l.textContent.startsWith('b')).click()`); await p.shot('filter'); await p.click('.als-filter .solid'); await sleep(60);
  w.same('b is hidden', await p.js(`[1,2,3].map((r)=>${V}.sheet.hidden(r))`), [0, 2, 0]);
  await p.click([o[0] + f[1][0], o[1] + f[1][1]]); await p.js(`(()=>{const s=document.querySelector('.als-rule select');s.value='>';document.querySelector('.als-rule input').value='1'})()`); await p.click('.als-filter .solid'); await sleep(60); w.same('a rule too', await p.js(`[1,2,3].map((r)=>${V}.sheet.hidden(r))`), [2, 2, 0]);
  await s.button('Filter and views'); await s.menu('Take the filter'); w.same('all again', await p.js(`[1,2,3].map((r)=>${V}.sheet.hidden(r))`), [0, 0, 0]);
  const [ex, ey] = await s.head('B'); await p.drag([ex + 49, ey], [ex + 109, ey]); w.same('a wider column', await p.js(`${V}.sheet.C.sizeAt(1)`), 160);
  const [fx2] = await s.head('B'); await p.click([fx2 + 79, ey], { times: 2 }); w.check('and as wide as needed', await p.js(`${V}.sheet.C.sizeAt(1)<60`), await p.js(`${V}.sheet.C.sizeAt(1)`));
  await p.drag(await s.at('F2'), await s.at('G3')); await s.button('Merge'); w.same('merged', await s.sel(), 'F2 F2:G3'); await p.type('m'); await p.key('Enter'); w.same('Enter leaves it below', await s.sel(), 'F4 F4'); await p.key('ArrowUp'); w.same('and goes back in', await s.sel(), 'F2 F2:G3'); await s.button('Merge'); w.same('apart', await p.js(`${V}.sheet.merged.length`), 0);
  await p.drag(await s.at('A1'), await s.at('B1')); await p.key('b', 2); w.same('bold', (await s.look('B1')).bold, true); await p.key('4', 10); w.same('dollars', (await s.look('B1')).format, undefined);
  await p.js(`${V}.freeze(1,1)`); await p.js(`${V}.grid.scrollTo(900,900)`); await sleep(60); await p.click(await s.at('A1')); w.same('frozen cells stay', await s.sel(), 'A1 A1');

  // find and replace
  await s.fresh(); await s.put('A1', ['apple', 'Apple pie', '=A1&"s"', 'pear']); await p.key('f', 2); await sleep(40); await p.type('apple'); await sleep(200);
  w.same('found', await p.js(`document.querySelector('.als-count').textContent`), '1 of 3'); await p.key('Enter'); w.same('the next', await s.sel(), 'A2 A2'); await p.key('Escape');
  await p.key('h', 2); await sleep(30); await p.type('apple'); await sleep(200); await p.click('.als-replace input'); await p.type('fig'); await s.button('All'); await sleep(60); w.same('replaced', await s.vals('A1 A2 A3 A4'), ['fig', 'fig pie', 'figs', 'pear']); await s.button('Close');

  // notes, names, and going there
  await s.go('B2'); await p.key('F2', 8); await sleep(40); await p.type('look here'); await p.key('Escape'); await sleep(40); w.same('a note', await p.js(`${V}.sheet.cell(1,1).n`), 'look here');
  await p.drag(await s.at('C1'), await s.at('C3')); await p.click('.als-name'); await p.type('Prices'); await p.key('Enter'); await sleep(40); await s.go('D5'); await p.type('=ROWS(Prices)'); await p.key('Enter'); w.same('a name', await s.val('D5'), 3);
  await p.click('.als-name'); await p.type('prices'); await p.key('Enter'); w.same('go to a name', await s.sel(), 'C1 C1:C3'); await p.click('.als-name'); await p.type('AA900000'); await p.key('Enter'); await sleep(60); w.same('far away', await s.sel(), 'AA900000 AA900000'); w.check('and it is seen', await p.js(`(()=>{const v=${V},b=v.grid.box(v.range);return b.y>0&&b.y<v.grid.h&&b.x>0&&b.x<v.grid.w})()`));

  // writing with an input method
  await s.go('B4'); await p.c('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await p.c('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 }); await p.type('日本'); await p.key('Enter'); await sleep(40); w.same('Japanese', await s.val('B4'), '日本');
  w.check('a screen reader hears it', (await p.js(`document.querySelector('.als-live').textContent`)).length > 1);
});
