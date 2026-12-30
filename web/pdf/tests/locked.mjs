// Files with a password in the page: asking, changing, saving, undoing, limits, pages of other files, and what another computer saved.
import { live, sleep } from './live.mjs';
import { start } from './tools.mjs';
import { Pdf, tools } from './lib.mjs';

const F = '/Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>', open = tools.pdf([], 'BT /F1 20 Tf 72 700 Td (The river runs behind the mill) Tj ET', F), pass = 'Grüße 1é';
const file = tools.locked(open, { r: 6, user: pass, owner: 'owner', packs: true }), wish = tools.locked(open, { r: 4, aes: true, user: '', owner: 'owner', may: false }), both = tools.locked(open, { r: 3, user: 'user', owner: 'owner', may: false });
if (!file) { console.log('== locked: left out, libqpdf isn’t here'); process.exit(0); }
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
live('locked', +process.env.PORT || 7456, async (w) => {
  const p = await start(w), { check } = w, text = (s) => p.js(`document.querySelector(${JSON.stringify(s)})?.textContent || ''`), asks = () => p.js("!!document.querySelector('.alpdf-password input')"), kept = async () => p.js('page.now.file.bytes.length');
  await p.dark(false); await p.open(file, 'Locked'); check('it asks', /This PDF has a password/.test(await text('.alpdf-locked')) && await asks()); await sleep(200); await p.shot('locked');
  check('the field has the keys', await p.js("document.activeElement === document.querySelector('.alpdf-password input')"));
  w.same('nothing for the browser to remember', await p.js("(() => { const i = document.querySelector('.alpdf-password input'); return [i.type, i.autocomplete, i.name, i.id, !!i.closest('form')]; })()"), ['password', 'one-time-code', '', '', false]);
  await p.key('Enter'); check('an empty one is told', /Enter the password/.test(await text('.alpdf-wrong')));
  for (let i = 0; i < 3; i++) { await p.type(`wrong ${i}`); await p.key('Enter'); await w.until('a wrong one is told', async () => /Wrong password/.test(await text('.alpdf-wrong'))); } await p.shot('wrong');
  check('what was typed is marked, to type over it', await p.js("(() => { const i = document.querySelector('.alpdf-password input'); return document.activeElement === i && i.selectionStart === 0 && i.selectionEnd === i.value.length; })()"));
  await p.click('.alpdf-password .alpdf-text'); w.same('it can be shown', await p.js("document.querySelector('.alpdf-password input').type"), 'text'); await p.click('.alpdf-password .alpdf-text');
  await p.js("document.querySelector('.alpdf-password input').select()"); await p.type(pass); await p.key('Enter'); await w.until('the right one opens it', () => p.js('!!page.app.ready_')); await p.calm(); await p.shot('opened');
  check('with its words', /river runs/.test(await p.js("page.app.view.text(0)?.s || ''")) || /river/.test(await p.js('Pdf.text(page.app.book.doc.whole)')));
  w.same('opening it changes nothing', [await p.js('page.now.program.unsaved'), same(await p.saved(), file)], [false, true]); check('a draft would be the file as it was', await p.js('page.now.program.bytes() === page.app.last'));
  check('the password isn’t kept anywhere', !(await p.js("JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.documentElement.outerHTML, [...document.querySelectorAll('input')].map((i) => i.value)])")).includes('Grüße'));
  await p.key('x'); await sleep(100); check('it is told before the first change', /saved without a password/.test(await text('dialog[open]')) && /can open it/.test(await text('dialog[open]'))); await p.shot('before the change');
  await p.click('dialog[open] .quiet'); w.same('and nothing happened', [(await p.marks()).length, await p.js('page.now.program.unsaved')], [0, false]);
  await p.js("page.app.may()"); await sleep(80); await p.click('dialog[open] .solid'); await sleep(80); await p.js("page.app.tools.choose('cross')"); await p.click(await p.spot(0, 300, 500)); w.same('then it can be changed', (await p.marks()).length, 1);
  const now = await p.saved(); check('what is saved has no password', !Pdf.plain(now).lock && !Pdf.raw(now).includes('/Encrypt')); check('and the words are there', /river/.test(await Pdf.text(now))); check('and that is said', /no longer has a password/.test(await text('.alpdf-notices'))); await p.shot('without'); if (tools.pdftotext) check('another program reads it', /river/.test(tools.words(now, 1)));
  await p.js('page.app.undo()'); check('undoing it all gives the file with its password back', same(await p.saved(), file)); check('and the line goes', !/no longer has a password/.test(await text('.alpdf-notices'))); await p.js('page.app.redo()'); await p.saved();
  // another computer
  await p.open(file, 'Two'); await p.type(pass); await p.key('Enter'); await w.until('open again', () => p.js('!!page.app.ready_ && !!page.app.view.sheets.length')); await p.calm(); await p.js('page.app.agreed = true');
  const k = new Pdf.Book(Pdf.plain(file, pass).doc); k.do('', (t) => Pdf.addMark(t, t.doc.pages[0].ref, { kind: 'box', rect: [100, 100, 200, 200], color: [1, 0, 0], width: 2 })); const other = Buffer.from(k.bytes()).toString('base64');
  await p.js("page.app.tools.choose('cross')"); await p.click(await p.spot(0, 300, 500)); await p.js(`page.now.program.changed(Uint8Array.from(atob('${other}'), (c) => c.charCodeAt(0))).then(() => true)`); w.same('what two computers changed goes together', (await p.marks()).map((m) => m.kind).sort(), ['box', 'cross']); check('also in Drive', (await Pdf.marksOf(new Pdf.Doc(await p.saved()), 0)).length === 2);
  // only limits
  await p.dark(true); await p.open(wish, 'Limits'); await p.calm(); check('without a password it just opens', !(await asks())); await p.js("page.app.print()"); await sleep(80); check('what the author asked is said when printing', /asked that this file not be printed/.test(await text('dialog[open]'))); await p.shot('print'); await p.key('Escape'); await sleep(60);
  await p.js('page.app.about()'); await sleep(80); check('and in the details', /isn’t printed, changed, copied from or filled in/.test(await text('dialog[open]'))); await p.shot('about'); await p.key('Escape'); await sleep(60);
  await p.js("page.app.view.el.focus(), page.app.view.selectAll()"); await p.js("page.app.copyText('x')"); await sleep(60); check('and when copying', /asked not to copy from this file/.test(await p.js("document.querySelector('.alpdf-toasts')?.textContent || ''")));
  await p.js('page.app.may()'); await sleep(80); check('and before a change', /The author set limits/.test(await text('dialog[open]')) && !/without the password/.test(await text('dialog[open]'))); await p.shot('limits'); await p.key('Escape'); await sleep(60);
  await p.open(both, 'Owner'); await p.type('owner'); await p.key('Enter'); await w.until('the owner’s opens it too', () => p.js('!!page.app.ready_')); await p.calm(); w.same('and has no limits', await p.js('page.app.lock.limits'), []);
  // pages of a file with a password
  await p.dark(false); await p.open(open, 'Plain'); await p.calm(); await p.js(`(() => { const f = new File([Uint8Array.from(atob('${Buffer.from(file).toString('base64')}'), (c) => c.charCodeAt(0))], 'Other.pdf'); globalThis.came = page.app.insert([f], 1); })()`); await w.until('it asks for the other one', () => p.js("!!document.querySelector('dialog[open] .alpdf-password input')")); await p.shot('other');
  await p.type('no'); await p.key('Enter'); await w.until('wrong', async () => /doesn’t open/.test(await text('dialog[open] .alpdf-wrong'))); await p.type(pass); await p.key('Enter'); await p.js('came.then(() => true)'); w.same('its page came in', await p.js('page.app.book.doc.pages.length'), 2);
  // an earlier version, closing while it asks, dark and a phone
  await p.open(file, 'Old', '{ readonly: true }'); await p.type(pass); await p.key('Enter'); await w.until('an old version opens too', () => p.js('!!page.app.ready_')); await p.calm();
  await p.open(file, 'Closing'); await p.type('half'); w.same('it can be closed while it asks', await p.js("page.now.program.close().then(() => page.app.gone)"), true);
  await p.open(file, 'Phone'); await p.size(390, 800, true); await p.dark(true); await sleep(150); await p.shot('phone dark'); await p.type(pass); await p.key('Enter'); await w.until('on a phone too', () => p.js('!!page.app.ready_')); await p.calm(); await p.dark(false); await p.js('page.app.may()'); await sleep(200); await p.shot('phone change');
});
