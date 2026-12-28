// Putting marks on a page and changing them, with the mouse and with the keyboard. What is saved is read again.
import { live, sleep } from './live.mjs';
import { start } from './tools.mjs';
import { Pdf, tools } from './lib.mjs';

live('marks', 8102, async (w) => {
  const p = await start(w), { same, check } = w; await p.calm(); const kinds = async (i = 0) => (await p.marks(i)).map((m) => m.kind);
  let a = await p.word(0, 'rent'), z = await p.word(0, 'month'); await p.drag(a.a, z.z); await p.click('[data-tool=highlight]'); same('marked text gets highlighted at once', await kinds(), ['highlight']);
  await p.tool('highlight'); a = await p.word(0, 'person'); await p.click(a.m, { times: 2 }); same('with the tool each marking does', await kinds(), ['highlight', 'highlight']);
  await p.key('z', 2); same('undo', await kinds(), ['highlight']); await p.key('y', 2); same('redo', (await kinds()).length, 2); await p.key('Escape');
  a = await p.word(0, 'rent'); await p.click(a.m); same('a click chooses the mark', await p.js('page.app.tools.on?.m.kind'), 'highlight'); await p.click('.alpdf-colors [aria-label=Green]'); same('another colour', await p.js("page.app.tools.on.m.color.map((v) => +v.toFixed(2))"), [0.45, 0.85, 0.45]); await p.calm(); await p.shot('mark');
  await p.key('Delete'); same('Delete takes it away', (await kinds()).length, 1);
  // a note
  await p.tool('note'); await p.click(await p.spot(0, 520, 700)); await p.wait(150); await p.type('Is this right?'); await p.wait(650); await p.shot('note'); await p.key('Escape'); let m = (await p.marks()).find((q) => q.kind === 'note'); same('a note with words', m?.text, 'Is this right?');
  await p.click(await p.spot(0, 520, 700)); await p.wait(100); await p.click('.alpdf-sendrow textarea'); await p.type('Yes, it is'); await p.key('Enter'); await p.wait(100); m = (await p.marks()).find((q) => q.kind === 'note'); same('an answer', m.replies, ['Yes, it is']); await p.click('(() => [...document.querySelectorAll(".alpdf-card button")].find((b) => b.textContent === "Done"))()'); same('done', (await p.marks()).find((q) => q.kind === 'note').done, true);
  // text
  await p.key('Escape'); await p.js("page.app.view.zoomTo('page')"); await p.tool('text'); await p.click(await p.spot(0, 80, 300)); await p.wait(100); await p.type('Written here'); await p.shot('writing'); await p.click(await p.spot(0, 400, 200)); await p.wait(60); await p.key('Escape'); await p.key('Escape'); await p.calm(); m = (await p.marks()).find((q) => q.kind === 'text'); same('text on the page', m?.text, 'Written here'); await p.shot('written');
  const undo = await p.js('page.app.book.past.length'); check('typing is one step', (await p.js('page.app.book.past.at(-1).label')) !== undefined, undo);
  // moving with the mouse, sizes, arrows
  const c = [(m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2]; await p.drag(await p.spot(0, ...c), await p.spot(0, c[0] + 100, c[1] - 50)); const n = (await p.marks()).find((q) => q.kind === 'text'); check('moved with the mouse', Math.abs(n.rect[0] - m.rect[0] - 100) <= 2 && Math.abs(n.rect[1] - m.rect[1] + 50) <= 2, [m.rect, n.rect]); await p.calm(); await p.shot('moved');
  await p.key('ArrowRight', 8); const o = (await p.marks()).find((q) => q.kind === 'text'); check('and with the arrows', o.rect[0] - n.rect[0] >= 6, [n.rect, o.rect]);
  await p.key('Escape'); await p.key('r'); await p.drag(await p.spot(0, 300, 260), await p.spot(0, 420, 200)); await p.wait(80); m = (await p.marks()).find((q) => q.kind === 'box'); same('a rectangle', m?.rect, [300, 200, 420, 260]);
  await p.drag('[data-grip=se]', await p.spot(0, 460, 180)); m = (await p.marks()).find((q) => q.kind === 'box'); check('pulled larger', Math.abs(m.rect[2] - 460) < 3 && Math.abs(m.rect[1] - 180) < 3, m.rect);
  await p.key('Escape'); await p.key('a'); await p.drag(await p.spot(0, 100, 150), await p.spot(0, 250, 180)); await p.wait(60); await p.drag('[data-grip=end]', await p.spot(0, 270, 120)); same('an arrow whose end moves', await p.js("Pdf.marksOf(page.app.book.doc, 0).find((m) => m.kind === 'arrow').d.list('L').map(Math.round)"), [100, 150, 270, 120]);
  await p.key('Escape'); await p.key('d'); await p.drag(await p.spot(0, 300, 120), await p.spot(0, 340, 150)); await p.drag(await p.spot(0, 340, 120), await p.spot(0, 300, 150)); same('two quick lines are one drawing', await p.js("Pdf.marksOf(page.app.book.doc, 0).filter((m) => m.kind === 'draw').map((m) => m.d.list('InkList').length)"), [2]);
  await p.key('Escape'); await p.key('x'); await p.click(await p.spot(0, 400, 130)); await p.click(await p.spot(0, 430, 130)); same('ticks one after the other', (await kinds()).filter((k) => k === 'tick').length, 2); await p.key('Escape'); await p.calm(); await p.shot('all');
  // only with the keyboard
  const had = (await kinds()).length; await p.click(await p.spot(0, 560, 60)); await p.key('o'); await p.key('Enter'); await p.key('ArrowDown'); await p.key('Escape'); same('a mark without the mouse', (await kinds()).length, had + 1);
  // a picture
  await p.js(`(async () => { const c = document.createElement('canvas'); c.width = 200; c.height = 100; const x = c.getContext('2d'); x.fillStyle = 'teal'; x.fillRect(20, 20, 160, 60); const b = await new Promise((r) => c.toBlob(r)); await page.app.placePicture(b); })()`); m = (await p.marks()).find((q) => q.kind === 'picture'); check('a picture keeps its shape', m && Math.abs((m.rect[2] - m.rect[0]) / (m.rect[3] - m.rect[1]) - 2) < 0.05, m); await p.key('Escape');
  // what is in the file
  const bytes = await p.saved(), d = new Pdf.Doc(bytes); same('the file has them all', Pdf.marksOf(d, 0).map((q) => q.kind).sort(), (await kinds()).sort()); check('written behind the old one', !d.repaired); check('each has a look of its own', Pdf.marksOf(d, 0).every((q) => q.d.dict('AP')?.get('N')));
  if (tools.pdftoppm) { const g = tools.color(bytes, 60); let dark = 0; for (let i = 0; i < g.b.length; i += 3) if (g.b[i] > 200 && g.b[i + 1] < 90) dark++; check('another program shows them', dark > 100, dark); }
  // the list of notes
  await p.calm(); await p.shot('before'); await p.click('[aria-label="Pages, contents and notes"]'); await p.click('.alpdf-tabs [aria-label=Notes]'); await p.wait(80); same('the list has them', await p.js("document.querySelectorAll('.alpdf-notes button').length"), Pdf.marksOf(d, 0).length); await p.shot('notes');
  // everything back
  await p.js('page.app.view.el.focus()'); for (let i = 0; i < 60; i++) await p.key('z', 2); same('everything can be taken back', await kinds(), []); same('to the very same file', await p.js('page.app.book.doc.changed.size'), 0);
  await sleep(10);
});
