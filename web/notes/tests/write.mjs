// Writing: the first letter, Escape, lists, looks, undo, a word that an input method puts together, pasting, and the way back.
import { live, sleep, CTRL, ALT, SHIFT } from './live.mjs';
await live('write', 7801, async (w) => {
  const t = await w.window({}), same = async (n, f, want) => { let v; for (let i = 0; i < 40; i++) { v = await f(); if (JSON.stringify(v) === JSON.stringify(want)) break; await sleep(30); } w.check(n, JSON.stringify(v) === JSON.stringify(want), v); }, first = async () => (await t.notes())[0];
  await sleep(300); await t.shot('board');
  await t.open('[]');
  // The very first letter counts.
  await t.type('Milk and '); await t.key('b', CTRL); await t.type('bread'); await t.key('b', CTRL); await t.type(' today');
  await same('typing on the board begins a note', first, '|Milk and bread today');
  w.check('bold', await t.is(`a.board.notes[0].body[0].runs[1].t==='bread'&&a.board.notes[0].body[0].runs[1].a.b===1`));
  await t.shot('writing');
  await t.key('Escape');
  await same('Escape keeps it', t.cards, ['Milk and bread today']);
  w.check('and closes it', await t.is('!w'));
  await w.until('it is saved at once', () => t.js(`Notes.text(Notes.now().last).includes('today')`));
  await sleep(250);
  w.check('the card has the focus and is there', await t.js(`document.activeElement.classList.contains('nt-card')&&getComputedStyle(document.activeElement).visibility==='visible'`));
  await t.key('Enter'); await t.type('.'); await same('Enter opens it with the cursor at the end', first, '|Milk and bread today.');
  await t.key('Escape'); await sleep(250);
  await t.type('x'); await t.key('Backspace'); await t.key('Escape'); await sleep(250);
  await same('a note with nothing in it isn’t kept', t.notes, ['|Milk and bread today.']);
  // A list, with shorthand.
  await t.type('[] one\ntwo\nthree'); await t.key('Tab'); await t.type('\nfour');
  await same('a checklist', first, '|o one|o two|>o three|>o four');
  await t.key('Enter', CTRL); await same('Ctrl+Enter ticks', first, '|o one|o two|>o three|>+ four');
  await sleep(260); await t.shot('list');
  await t.click(`(document.querySelectorAll('.nt-gutter .nt-box')[0])`); await same('and so does a click', first, '|+ one|o two|>o three|>+ four');
  await sleep(260);
  w.check('ticked ones are below', await t.js(`[...document.querySelectorAll('.nt-edit .ln')].map(e=>e.textContent).join()`) === 'two,three,2 ticked,one,four', await t.js(`[...document.querySelectorAll('.nt-edit .ln')].map(e=>e.textContent).join()`));
  const p = await t.pos(`(document.querySelectorAll('.nt-grip')[0])`), q = await t.pos(t.line('three'));
  w.check('there is a handle', !!p);
  await t.key('z', CTRL); await same('undo', first, '|o one|o two|>o three|>+ four'); await t.key('y', CTRL); await same('redo', first, '|+ one|o two|>o three|>+ four');
  // The title.
  await t.click('.nt-title'); await t.type('My list\n'); await same('the title', first, 'My list|+ one|o two|>o three|>+ four');
  await t.type('x'); await same('Enter goes into the text', first, 'My list|+ one|o xtwo|>o three|>+ four');
  await t.key('Escape'); await sleep(250); await t.key('z', CTRL);
  await same('after closing, undo takes back all of it', t.notes, ['|Milk and bread today.']); await t.key('y', CTRL); await same('and redo brings it back', first, 'My list|+ one|o xtwo|>o three|>+ four');
  // Ticking on the card.
  await sleep(250); await t.click(`${t.card('My list')}.querySelector('[data-tick]')`); await same('ticking on the card', first, 'My list|+ one|+ xtwo|>+ three|>+ four');
  // Moving items.
  await t.open(`[{title:'L',body:['a','b','c','d'].map(x=>say(x,{is:'check'}))}]`); await t.click(t.card('L')); await sleep(260);
  const h = async (i) => t.js(`(()=>{const r=document.querySelectorAll('.nt-mark')[${i}].querySelector('.nt-grip').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
  const [a, , c] = [await h(0), 0, await h(2)];
  await t.mouse('mouseMoved', ...a); await t.mouse('mousePressed', ...a); for (let i = 1; i <= 8; i++) await t.mouse('mouseMoved', a[0], a[1] + (c[1] + 6 - a[1]) * i / 8, { buttons: 1, button: 'left' }); await sleep(180); await t.shot('moving-item'); await t.mouse('mouseReleased', a[0], c[1] + 6);
  await same('an item is moved with the mouse', first, 'L|o b|o c|o a|o d'); await sleep(200);
  const s = await h(3); await t.drag(s, [s[0] + 30, s[1]]); await same('and indented', first, 'L|o b|o c|o a|>o d'); await sleep(200);
  await t.click(t.line('b')); await t.key('ArrowDown', ALT | SHIFT); await same('and moved with keys', first, 'L|o c|o b|o a|>o d');
  // An input method.
  await t.key('End'); await t.c('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await t.c('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 }); await t.c('Input.insertText', { text: '日本' });
  await same('an input method', first, 'L|o c|o b日本|o a|>o d');
  w.check('the page shows the same', await t.js(`[...document.querySelectorAll('.nt-edit .ln')].map(e=>e.textContent).join()`) === 'c,b日本,a,d');
  await t.key('Escape'); await sleep(250);
  // An input method that begins on the board.
  await t.c('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', windowsVirtualKeyCode: 229 }); await t.c('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 }); await t.c('Input.insertText', { text: '蚊' });
  await same('also as the first thing', first, '|蚊'); await t.key('Escape'); await sleep(250);
  // Pasting, links and cutting.
  const paste = (o, q = '.nt-edit') => t.js(`(()=>{const d=new DataTransfer();for(const [k,v] of Object.entries(${JSON.stringify(o)}))d.setData(k,v);(document.querySelector(${JSON.stringify(q)})||document.body).dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`);
  await t.open('[]'); await paste({ 'text/plain': '- one\n- two', 'text/html': '<ul><li>one</li><li><b>two</b></li></ul><img src=x onerror="document.title=\'BAD\'">' }, 'body'); await same('pasting on the board makes a note', first, '|- one|- two');
  w.check('without running anything', !(await t.js('document.title')).includes('BAD'));
  await t.key('Enter'); await t.key('Enter'); await t.type('see https://a.de/x and'); await same('an address', first, '|- one|- two|see https://a.de/x and');
  w.check('becomes a link', await t.is(`a.board.notes[0].body[2].runs.find(r=>r.a.link)?.t==='https://a.de/x'`));
  await t.key('a', CTRL); const cut = await t.js(`(()=>{const d=new DataTransfer();document.querySelector('.nt-edit').dispatchEvent(new ClipboardEvent('cut',{clipboardData:d,bubbles:true,cancelable:true}));return [d.getData('text/plain'),d.getData('application/x-allodial-notes')]})()`);
  w.check('cutting gives text', cut[0] === '- one\n- two\nsee https://a.de/x and', cut);
  await paste({ 'application/x-allodial-notes': cut[1] }); await same('and it comes back the same', first, '|- one|- two|see https://a.de/x and');
  await t.type(' **b** _i_ end'); w.check('marks while typing', await t.is(`a.board.notes[0].body[2].runs.map(r=>r.t+(r.a.b?'B':'')+(r.a.i?'I':'')).join('/').endsWith('bB/ /iI/ end')`), await t.is('a.board.notes[0].body[2].runs'));
  // Every key as a phone keyboard would send it, without asking.
  await t.key('Escape'); await sleep(250); w.check('nothing is left over', await t.js(`!document.querySelector('.nt-note, .nt-scrim, .nt-ghost, .nt-pop')`));
});
