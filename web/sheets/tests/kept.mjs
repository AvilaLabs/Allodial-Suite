// The page: 007 stays 007, a sum says what it leaves out, undo right after 1-2, and what is said about an Excel file. node web/sheets/tests/kept.mjs
import { cells, live, sleep } from './live.mjs';

await live('kept', 7612, async (w) => {
  const p = await w.window(), s = cells(p), { V } = s;
  const toast = (t) => w.until(`says ${t}`, () => p.js(`[...document.querySelectorAll('.toast,[role=status]')].some((x)=>x.textContent.includes(${JSON.stringify(t)}))`)), pill = () => p.js(`document.querySelector('.als-texts')?.textContent??null`), sums = async () => { await sleep(120); return p.js(`document.querySelector('.als-sums').textContent`); };
  await s.fresh(); await s.put('A1', ['Zip', '01234', '10001', '1234567890123456', '0049 30 1234']);
  w.same('kept', await s.vals('A2 A3 A4 A5'), ['01234', 10001, '1234567890123456', '0049 30 1234']);
  await s.go('A2'); w.same('no one sums it', await pill(), null); await p.key('F2'); w.same('no mark in front', await p.js(`${V}.cell.text`), '01234'); await p.key('Escape');

  await s.put('C1', ['Cost', '5', '007', '8']); await s.put('C5', ['=SUM(C2:C4)']); w.same('the sum', await s.val('C5'), 13); await toast('C3 is a text and is left out'); await p.shot('kept-toast');
  await s.go('C5'); w.same('the button at the sum', await pill(), '1 text value is ignored'); await p.shot('kept-sum'); await p.click('.als-texts'); await p.shot('kept-menu'); await s.menu('Go to first'); w.same('there', await s.sel(), 'C3 C3');
  w.same('the button at the text', await pill(), 'Text, so it’s not included in sums'); await p.drag(await s.at('C2'), await s.at('C4')); w.check('at the bottom', (await sums()).includes('Text ignored 1'), await sums());
  await p.dark(true); await s.go('C5'); await p.shot('kept-dark'); await p.dark(false);
  await p.click('.als-texts'); await s.menu('Convert to number'); w.same('now it counts', await s.vals('C3 C5'), [7, 20]); w.same('and the button is gone', await pill(), null); await p.key('z', 2); w.same('undone', await s.vals('C3 C5'), ['007', 13]);
  await s.go('C3'); await p.click(await s.at('C3'), { button: 'right' }); await s.menu('Convert to number'); w.same('by the menu', await s.val('C3'), 7);
  await s.put('C2', ['012']); await toast('012 stays a text, so C5 leaves it out');

  await s.put('E1', ['1-2']); w.same('a day', await p.js(`typeof ${V}.sheet.cell(0,4).v`), 'number'); await p.key('z', 2); w.same('what was typed', await s.val('E1'), '1-2'); await p.key('z', 2); w.same('nothing', await s.val('E1'), null); await p.key('y', 2); await p.key('y', 2); w.same('done again', await p.js(`typeof ${V}.sheet.cell(0,4).v`), 'number');
  await s.go('G1'); await s.paste(null, '007\t1\n08:30\t+4930123456'); w.same('pasted', await s.vals('G1 H1 H2'), ['007', 1, '+4930123456']);
  // an Excel file with more than a sheet can have
  const zip = `Zip.zip([['xl/workbook.xml','<workbook><sheets><sheet name="A" r:id="r1"/><sheet name="B" state="hidden" r:id="r2"/></sheets></workbook>'],['xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/a.xml"/><Relationship Id="r2" Type="x/worksheet" Target="worksheets/b.xml"/><Relationship Id="r3" Type="x/vbaProject" Target="vbaProject.bin"/></Relationships>'],['xl/vbaProject.bin','x'],['xl/worksheets/a.xml','<worksheet><sheetData><row r="1"><c r="A1"><f>CUBEVALUE(1)</f><v>7</v></c></row></sheetData></worksheet>'],['xl/worksheets/b.xml','<worksheet><sheetData/></worksheet>']].map(([name,data])=>({name,data})),{pack:true})`, bring = () => p.js(`(async()=>{const b=await ${zip},d=new DataTransfer();d.items.add(new File([b],'Costs.xlsx'));dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}))})()`), said = () => p.js(`[...document.querySelectorAll('.als-left li')].map((x)=>x.textContent)`);
  await bring(); await sleep(200); if (await p.js(`!!document.querySelector('dialog')&&!document.querySelector('.als-left')`)) await s.button('Leave it'); await w.until('says what is left out', async () => (await said()).length); w.same('in words', await said(), ['Macros', 'The function CUBEVALUE, shown as its last value', 'A hidden sheet, which you can see now']); await p.shot('left'); await p.dark(true); await p.shot('left-dark'); await p.dark(false); await p.size(390, 760, true); await sleep(200); await p.shot('left-phone'); await p.key('Escape'); w.same('closed', await p.js(`!!document.querySelector('dialog')`), false); w.same('and it is open', await s.val('A1'), 7);
  await s.go('A1'); await p.shot('kept-phone');
});
