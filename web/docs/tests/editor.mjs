// Writing in the page: typing, the cursor, undo, lists, tables, input methods, and changes that arrive from elsewhere.
//   node web/docs/tests/editor.mjs      SHOTS=folder keeps pictures
import { live, sleep, CTRL, ALT, SHIFT } from './live.mjs';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await live('editor', 7501, async (w) => {
  const t = await w.window(), { check } = w;
  const lines = async (n, want) => { const l = await t.lines(), s = (await t.screen()).map((x) => x.replace(/\u200b/g, '')); check(n, same(l, want), l); return s; };
  const both = () => t.js(`(()=>{const e=Docs.now();for(const x of document.querySelectorAll('.docs-edit .flow .para')){const b=Docs.edit.get(e.doc,x.dataset.id);if(!b)return 'gone '+x.dataset.id;const s=Docs.format.plain(b.runs).slice(x.from,x.to).replaceAll('\\ufffc',''),y=[...x.childNodes].filter(n=>!(n.dataset&&(n.dataset.o||n.dataset.fill!==undefined))).map(n=>n.textContent).join('');if(!s.replace(/\\s/g,'').startsWith(y.replace(/\\s/g,''))&&!y.includes(s))return [s,y]}return true})()`);

  await t.open('');
  await t.click('.docs-leaf');
  await t.type('Hello world');
  await lines('typing', ['Hello world']);
  check('the cursor is behind it', same(await t.sel(), [0, 11, 0, 11]), await t.sel());
  await t.key('Enter'); await t.type('Second');
  await lines('a new paragraph', ['Hello world', 'Second']);
  await t.key('Home'); await t.key('Backspace');
  await lines('backspace joins', ['Hello worldSecond']);
  check('and the cursor stays between', same(await t.sel(), [0, 11, 0, 11]), await t.sel());
  await t.key('z', CTRL);
  await lines('undo', ['Hello world', 'Second']);
  await t.key('y', CTRL);
  await lines('redo', ['Hello worldSecond']);
  await t.type(' ');
  await t.key('Backspace', CTRL);
  await lines('a word back', ['Hello Second']);
  await t.at(0, 0, 0, 5); await t.key('b', CTRL);
  check('bold', (await t.md()).startsWith('**Hello** Second'), await t.md());
  await t.at(0, 5); await t.type('X');
  check('text at the end of bold is bold', (await t.md()).startsWith('**HelloX**'), await t.md());
  check('the page shows the same', (await both()) === true, await both());

  // Shorthand at the start of a line.
  await t.open('');
  await t.click('.docs-leaf');
  await t.type('# Heading\n- one\ntwo\n');
  await t.key('Tab'); await t.type('deep\n'); await t.key('Enter'); await t.key('Enter'); await t.type('after\n[] task\n'); await t.key('Enter'); await t.type('> said');
  check('shorthand', (await t.md()) === '# Heading\n\n- one\n- two\n    - deep\n\nafter\n\n- [ ] task\n\n> said\n', await t.md());
  await t.open('');
  await t.click('.docs-leaf');
  await t.type('- x'); await t.key('z', CTRL); await t.key('z', CTRL);
  check('undo of a shorthand gives the letters back', /^- ?$/.test((await t.lines())[0]), await t.lines());

  // The mouse, words and paragraphs.
  await t.open('First line here\n\nSecond line there\n\nThird');
  const spot = async (n, i) => t.js(`(()=>{const e=Docs.now(),r=e.boxOf({id:Docs.edit.places(e.doc).all[${n}].id,at:${i}});return [r.left+1,r.top+r.height/2]})()`);
  await t.click(await spot(1, 9), { times: 2 });
  check('two clicks take a word', same(await t.sel(), [1, 7, 1, 11]) || same(await t.sel(), [1, 7, 1, 12]), await t.sel());
  await t.click(await spot(1, 9), { times: 3 });
  const s3 = await t.sel();
  check('three take the paragraph', s3[0] === 1 && s3[1] === 0 && (same(s3.slice(2), [1, 17]) || same(s3.slice(2), [2, 0])), s3);
  await t.key('ArrowLeft'); await sleep(60); // the bar over the selection goes
  await t.drag(await spot(0, 6), await spot(2, 3));
  check('dragging over three paragraphs', same(await t.sel(), [0, 6, 2, 3]), await t.sel());
  await t.type('Z');
  await lines('typing over them', ['First Zrd']);
  await t.key('z', CTRL);
  await lines('and back', ['First line here', 'Second line there', 'Third']);
  await t.key('a', CTRL); await t.key('Delete');
  await lines('everything away', ['']);
  await t.type('new');
  await lines('and on', ['new']);
  check('one paragraph on the page', same(await t.screen(), ['new']), await t.screen());

  // Arrows across the pages and out of tables.
  await t.open('Top\n\n| a | b |\n| --- | --- |\n| c | d |\n\nEnd');
  await t.at(0, 3); await t.key('ArrowRight');
  check('right goes into the table', same((await t.sel()).slice(0, 2), [1, 0]), await t.sel());
  await t.key('Tab'); await t.key('Tab'); await t.key('Tab'); await t.key('Tab');
  check('tab after the last cell makes a row', (await t.js(`Docs.now().doc.blocks[1].rows.length`)) === 3);
  await t.type('new cell');
  check('writing in it', (await t.md()).includes('| new cell |'), await t.md());
  await t.click('.docs-bar [data-do=table]'); await t.shot('table-menu'); await t.click(t.button('Insert column right'));
  check('a column more', (await t.js(`Docs.now().doc.blocks[1].cols.length`)) === 3);
  await t.click('.docs-bar [data-do=table]'); await t.click(t.button('Delete row'));
  check('a row less', (await t.js(`Docs.now().doc.blocks[1].rows.length`)) === 2);
  await t.at(1, 0, 2, 1); await t.key('Backspace');
  check('deleting over cells keeps the table', (await t.js(`Docs.now().doc.blocks[1].rows.length`)) === 2, await t.md());

  // Input methods.
  await t.open('日本\n\nrest');
  await t.at(0, 2);
  await t.js(`{const e=Docs.now(),E=Docs.edit,d=E.type(e.doc,E.caret(E.places(e.doc).all[1].id,4),'!').doc;window.theirs=Docs.format.write({...d,seen:{...d.seen,other1:1}})}`);
  for (const s of ['ｎ', 'に', 'にｈ', 'にほ', 'にほん']) await t.c('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
  check('while it is composed the page has it', (await t.js(`document.querySelector('.docs-edit .para').textContent`)).includes('にほん'));
  await t.js(`Docs.now().changed(theirs)`);
  await t.c('Input.insertText', { text: '日本' }); await sleep(60);
  await lines('Japanese', ['日本日本', 'rest!']);
  await t.type('a'); await lines('and on after it', ['日本日本a', 'rest!']);
  for (const s of ['n', 'ni']) await t.c('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
  await t.c('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 }); await sleep(60);
  await lines('a canceled one leaves nothing', ['日本日本a', 'rest!']);
  check('the page shows the same', (await both()) === true, await both());
  await t.key('z', CTRL); await t.key('z', CTRL);
  check('undo of the composition', (await t.lines())[0] === '日本', await t.lines());

  // Somebody else's changes.
  const md = Array.from({ length: 120 }, (_, i) => `Paragraph number ${i} with some words in it that fill about a line and a half of the page, so there is something to scroll.`).join('\n\n');
  await t.open(md);
  await t.js(`{const e=Docs.now();const a=Docs.edit.places(e.doc).all;e.go({id:a[60].id,at:10})}`);
  await sleep(150);
  await t.type('mine ');
  const before = await t.js(`(()=>{const e=Docs.now();return {y:e.boxOf(e.sel.h).top,at:e.sel.h.at,id:e.sel.h.id}})()`);
  await t.js(`(()=>{const e=Docs.now(),F=Docs.format,E=Docs.edit;const base=e.lastSaved||F.write(e.doc);let d=F.read(F.write(e.doc));const a=E.places(d).all;
    d=E.type(d,E.caret(a[2].id,0),'FAR ABOVE\\n').doc;for(let i=0;i<4;i++)d=E.split(d,E.caret(E.places(d).all[3].id,5)).doc;d=E.type(d,E.caret(E.places(d).all.find(p=>p.id===e.sel.h.id).id,0),'theirs ').doc;
    d={...d,seen:{...d.seen,other1:1}};e.changed(F.write(d))})()`);
  await sleep(150);
  const after = await t.js(`(()=>{const e=Docs.now();return {y:e.boxOf(e.sel.h).top,at:e.sel.h.at,id:e.sel.h.id,s:Docs.format.plain(Docs.edit.get(e.doc,e.sel.h.id).runs)}})()`);
  check('changes above don’t move what you look at', Math.abs(before.y - after.y) < 2, [before, after]);
  check('the cursor stays in the text', after.id === before.id && after.s.slice(after.at - 5, after.at) === 'mine ' && after.s.startsWith('theirs '), after);
  await t.type('more');
  await t.key('z', CTRL); await t.key('z', CTRL);
  const un = await t.js(`(()=>{const e=Docs.now();return Docs.format.plain(Docs.edit.get(e.doc,e.sel.h.id).runs)})()`);
  check('undo takes back only your own', un.startsWith('theirs Paragraph') && !un.includes('mine'), un);
  check('the page shows the same', (await both()) === true, await both());

  // Comments, finding, links.
  await t.open('The quick brown fox jumps over the lazy dog. The end.\n\nAnother fox here.');
  await t.at(0, 4, 0, 9); await t.key('m', CTRL | ALT); await sleep(80);
  await t.type('Is it quick?'); await t.shot('comment'); await t.key('Enter'); await sleep(80);
  check('a comment', (await t.js(`[...Docs.now().doc.comments.values()].map(c=>c.text+'|'+c.quote).join()`)) === 'Is it quick?|quick');
  check('the cursor is back in the text', await t.js(`document.activeElement===Docs.now().edit`));
  await t.key('f', CTRL); await t.type('fox'); await sleep(60);
  check('finding', (await t.js(`document.querySelector('.docs-find span').textContent`)) === '1 of 2', await t.js(`document.querySelector('.docs-find span').textContent`));
  await t.key('h', CTRL); await sleep(60); await t.shot('find');
  await t.click('[aria-label="Replace with"]'); await t.type('cat'); await t.click(t.button('All'));
  await lines('replacing all', ['The quick brown cat jumps over the lazy dog. The end.', 'Another cat here.']);
  await t.key('Escape'); await sleep(50);
  await t.at(1, 8, 1, 11); await t.key('k', CTRL); await sleep(60); await t.type('example.org/a'); await t.shot('link'); await t.key('Enter'); await sleep(50);
  check('a link', (await t.md()).includes('[cat](https://example.org/a)'), await t.md());
  await t.at(1, 0, 1, 7); await t.key('k', CTRL); await sleep(60); await t.type('javascript:alert(1)'); await t.key('Enter'); await sleep(50);
  check('a bad link is refused', !(await t.md()).includes('javascript'), await t.md());
  await t.key('Escape');
  await t.at(1, 3); await t.key('f', CTRL | ALT); await t.type('A footnote.'); await sleep(50);
  check('a footnote', /Ano\[\^1\]ther/.test(await t.md()) && (await t.md()).includes('[^1]: A footnote.'), await t.md());
  await t.shot('footnote');
  await t.at(0, 0); await t.key('Enter', CTRL); await sleep(80);
  check('a page break', (await t.js(`Docs.now().layout.pages.length`)) === 2);
});
