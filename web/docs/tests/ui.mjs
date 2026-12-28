// What is around the text: comments, page setup, headings, saving, reading only, damaged files, narrow windows, and the page
// opened as a file.
//   node web/docs/tests/ui.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { live, sleep, CTRL, ALT, SHIFT, WEB } from './live.mjs';
const D = createRequire(import.meta.url)('../docx.js'); createRequire(import.meta.url)('../convert.js');

await live('ui', 7506, async (w) => {
  const t = await w.window(), { check } = w;
  const click = async (n, within) => { await t.click(t.button(n, within)); await sleep(60); };
  const n = (s) => t.js(s);

  // Comments.
  await t.open('The quick brown fox.\n\nAnother line.');
  await t.at(0, 4, 0, 9); await t.key('m', CTRL | ALT); await sleep(60); await t.type('First'); await click('Comment', '.docs-card');
  await t.click('.docs-card'); await t.click('.docs-card textarea'); await t.type('An answer'); await t.key('Enter'); await sleep(80);
  check('an answer', (await n(`[...Docs.now().doc.comments.values()][0].replies.map(r=>r.text).join()`)) === 'An answer');
  check('it is shown', (await n(`document.querySelector('.docs-card').textContent`)).includes('An answer'));
  await click('Settle', '.docs-card');
  check('settling puts it away and keeps it', await n(`!document.querySelector('.docs-card')&&[...Docs.now().doc.comments.values()][0].done===1`));
  check('the text isn’t marked any more', !(await n(`!!document.querySelector('.said')&&getComputedStyle(document.querySelector('.said')).backgroundColor!=='rgba(0, 0, 0, 0)'`)));
  await t.key('z', CTRL); await sleep(80);
  check('undo brings it back', await n(`!!document.querySelector('.docs-card')`));
  await t.click('.docs-card'); await click('Delete', '.docs-card');
  check('deleting it', await n(`Docs.now().doc.comments.size===0&&!document.querySelector('.docs-edit .said')`));

  // A comment over a footnote and its sign.
  await t.open('Words with a note[^1] in them.\n\n[^1]: The note'); await t.at(0, 2, 0, 20); await t.key('m', CTRL | ALT); await sleep(60); await t.type('All of it'); await t.key('Enter'); await sleep(80);
  check('a comment over a footnote', await n(`document.querySelectorAll('.docs-card').length===1&&document.querySelector('.docs-edit .ref').dataset.c?.length>0`));

  // Page setup.
  await click('More'); await click('Page setup'); await click('Letter', '.docs-setup'); await click('Sideways', '.docs-setup'); await click('Number the pages', '.docs-setup'); await click('Save', '.docs-setup'); await sleep(100);
  check('page setup', await n(`(()=>{const d=Docs.now().doc,s=document.querySelector('.docs-sheet');return d.page.size==='letter'&&d.page.wide===1&&s.textContent.includes('Page 1 of 1')&&Math.round(s.offsetWidth)===1056})()`), await n(`JSON.stringify(Docs.now().doc.page)+document.querySelector('.docs-sheet').offsetWidth`));
  await t.key('z', CTRL); await sleep(60);
  check('undo of it', await n(`Docs.now().doc.page.size==='a4'`));

  // Columns by hand.
  await t.open('| a | b |\n| --- | --- |\n| c | d |');
  const cell = await n(`(()=>{const r=document.querySelector('.docs-edit td').getBoundingClientRect();return [r.right-1,r.top+10]})()`);
  await t.mouse('mouseMoved', cell[0], cell[1]); await t.drag(cell, [cell[0] - 100, cell[1]]);
  const wide = await n(`(()=>{const [a,b]=document.querySelectorAll('.docs-edit td');return a.offsetWidth/b.offsetWidth})()`);
  check('dragging a column', wide > 0.4 && wide < 0.6, wide);
  check('and it stays in the document', await n(`(()=>{const [a,b]=Docs.now().doc.blocks[0].cols;return a.w/b.w<.6})()`));

  // Suggested edits from a Word file.
  await n(`{const F=Docs.format,d=Docs.read.markdown('x'),b=d.blocks[0];Docs.page.show(F.write({...d,blocks:[F.para(b.id,F.NORMAL,[F.run('Keep '),F.run('new',F.look({added:'s1'})),F.run('old',F.look({removed:'s1'})),F.run(' end')])],suggestions:new Map([['s1',{by:'Emil',at:1}]])}),'S')}`); await sleep(200);
  await t.click('.docs-edit .added'); await sleep(80); await t.shot('suggestion');
  check('it says who', (await n(`document.querySelector('.docs-card')?.textContent||''`)).includes('Emil'));
  await click('Accept', '.docs-card');
  check('accepting', (await t.lines())[0] === 'Keep new end' && await n(`!document.querySelector('.docs-edit .added')`), await t.lines());
  await t.key('z', CTRL); await sleep(50); await t.click('.docs-edit .removed'); await sleep(80); await click('Refuse', '.docs-card');
  check('rejecting', (await t.lines())[0] === 'Keep old end', await t.lines());

  // Headings.
  await t.open('# One\n\n' + 'Text here.\n\n'.repeat(80) + '## Two\n\nEnd');
  await click('Headings'); check('headings', (await n(`[...document.querySelectorAll('.docs-side button')].map(b=>b.textContent).join()`)) === 'One,Two');
  await click('Two', '.docs-side'); await sleep(100);
  check('a click goes there', await n(`(()=>{const e=Docs.now(),b=e.caretBox();return b.top>0&&b.bottom<innerHeight&&Docs.format.plain(Docs.edit.get(e.doc,e.sel.h.id).runs)==='Two'})()`));
  await click('Headings');

  // Zoom keeps the pages.
  const pages = await n(`Docs.now().layout.pages.length`);
  await n(`{const e=Docs.now();e.zoom=1.5;e.resize();e.show()}`); await sleep(60);
  check('zoom', await n(`Math.round(document.querySelector('.docs-sheet').getBoundingClientRect().width)>1000`) && (await n(`Docs.now().layout.pages.length`)) === pages);
  const at = await n(`(()=>{const e=Docs.now();e.scroller.scrollTop=0;e.draw(e.range());const r=e.boxOf({id:Docs.edit.places(e.doc).all[1].id,at:5});return [r.left+1,r.top+r.height/2]})()`);
  await t.click(at); check('a click lands right when zoomed', (await t.sel()).slice(0, 2).join() === '1,5', await t.sel());
  await n(`{const e=Docs.now();e.zoom=1;e.resize();e.show()}`);

  // Saving, and somebody else's version with no word lost. A made-up file that both sides have.
  await n(`{window.made=(readonly)=>{const box=document.createElement('div');box.style.cssText='position:fixed;inset:0;z-index:50;background:var(--main)';document.body.append(box);const f={name:'Shared',readonly,saves:[],b:Docs.format.write(Docs.read.markdown('Start of it.\\n\\nSecond.')),read:async()=>f.b,save:async(b)=>{f.b=b;f.saves.push(b)},rename:async()=>{}};return new Promise(r=>{const s=Docs.open(box,f,{ready:()=>r({f,s,box})})})}}`);
  await n(`made(false).then(x=>{window.A=x;return true})`);
  await t.click('body > div:last-child .docs-leaf .para'); await t.key('End'); await t.type(' Mine.'); 
  check('not saved at every letter', (await n(`A.f.saves.length`)) <= 1);
  await sleep(1000);
  check('saved soon after', await n(`A.f.saves.length>=1&&Docs.text(A.f.b).includes('Start of it. Mine.')`));
  await n(`{const F=Docs.format,E=Docs.edit;let d=F.read(A.f.saves[0]);d=E.type(d,E.caret(d.blocks[1].id,7),' Theirs.').doc;window.B=F.write({...d,seen:{...d.seen,b1:1}})}`);
  await t.type(' More.'); await n(`A.s.changed(B)`); await sleep(1100);
  check('both are there and saved', (await n(`Docs.text(A.f.b)`)).trim() === 'Start of it. Mine. More.\nSecond. Theirs.', await n(`Docs.text(A.f.b)`));
  const saves = await n(`A.f.saves.length`);
  await n(`A.s.changed(A.f.b)`); await sleep(1000);
  check('its own version coming back changes nothing', (await n(`A.f.saves.length`)) === saves);
  await t.type(' Last.');
  check('closing saves what is left', await n(`A.s.close().then(()=>Docs.text(A.f.b).includes('More. Last.')&&!A.box.querySelector('.docs')).finally(()=>A.box.remove())`));

  // Two editors that send each other every version, while both are typed in.
  const two = await n(`(async()=>{const x=await made(false),y=await made(false);y.f.b=x.f.b;await y.s.close();const box=y.box;y.s=await new Promise(r=>{const s=Docs.open(box,y.f,{ready:()=>r(s)})});const E=Docs.edit,wait=(ms)=>new Promise(r=>setTimeout(r,ms));const link=(p,q)=>{const save=p.f.save;p.f.save=async(b)=>{await save(b);await wait(30);q.s.changed(b)}};link(x,y);link(y,x);
    for(let i=0;i<40;i++){for(const [z,c,k] of [[x,'a',0],[y,'b',1]]){const e=z.s.editor;if(i===0)e.sel=E.caret(e.doc.blocks[k].id,3);e.type(c)}if(i%7===0)await wait(300);else await wait(20)}
    await wait(3500);const a=Docs.text(x.f.b),b=Docs.text(y.f.b),same=Docs.text(x.f.b)===y.s.editor.doc.blocks.map(z=>Docs.format.plain(z.runs)).join('\\n'),on=x.s.editor.doc.blocks.map(z=>Docs.format.plain(z.runs)).join('\\n');await x.s.close();await y.s.close();x.box.remove();y.box.remove();return [a,b,same,on]})()`);
  check('two people writing end with the same document', two[0] === two[1] && two[2] && two[0].match(/a/g).length === 41 && (two[0].match(/b{40}/) || []).length === 1, two);

  // Reading only, and damaged.
  await n(`made(true).then(x=>{window.R=x;return true})`);
  check('reading only has no way to change it', await n(`!R.box.querySelector('[aria-label=Bold]')&&R.box.querySelector('.docs-edit').contentEditable!=='true'`));
  await t.click('body > div:last-child .docs-leaf .para'); await t.type('no'); await t.key('Backspace');
  check('typing does nothing', !(await n(`Docs.text(Docs.format.write(R.s.editor.doc))`)).includes('no') && await n(`R.f.saves.length===0`));
  await n(`R.s.changed(B)`); check('but it follows changes', (await n(`R.box.textContent`)).includes('Theirs.')); await n(`R.s.close().then(()=>R.box.remove())`);
  for (const [name, bytes] of [['damaged', `new TextEncoder().encode('{"aldoc":1,"page":')`], ['something else', `new Uint8Array(300).fill(9)`], ['newer', `new TextEncoder().encode('{"aldoc":9}\\n\\n')`]]) {
    const said = await n(`(async()=>{const box=document.createElement('div');document.body.append(box);let e;const s=await new Promise(r=>{const q=Docs.open(box,{name:'x',read:async()=>${bytes},save:async()=>{throw 1}},{ready:(x)=>{e=x;r(q)}})});const out=box.textContent;await s.close();box.remove();return out})()`);
    check(`a ${name} file has a message`, /can’t be opened/.test(said) && said.length > 40, said);
  }

  // Keyboard only.
  await t.open('Some text'); await t.at(0, 2);
  await t.key('Escape'); await t.key('Tab'); 
  check('Tab leaves the text after Escape', await n(`document.activeElement!==Docs.now().edit`));
  check('the text says what it is', await n(`(()=>{const e=Docs.now().edit;return e.getAttribute('role')==='textbox'&&e.getAttribute('aria-multiline')==='true'&&!!e.getAttribute('aria-label')})()`));
  check('every button has a name', await n(`[...document.querySelectorAll('button')].every(b=>b.textContent.trim()||b.getAttribute('aria-label'))`));
  await t.c('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(200); // where not everything has room in the bar
  await t.click('.docs-leaf .para'); await click('Insert'); await t.key('ArrowDown'); await t.key('ArrowDown');
  check('arrows in a menu', (await n(`document.activeElement.textContent`)).startsWith('Footnote'));
  await t.key('Escape'); await sleep(50); check('and back to the text', await n(`document.activeElement===Docs.now().edit&&!document.querySelector('.docs-pop')`)); await t.c('Emulation.clearDeviceMetricsOverride'); await sleep(200);

  // From right to left.
  await t.open('שלום עולם\n\nLeft');
  check('Hebrew starts at the right', await n(`(()=>{const p=document.querySelector('.docs-edit .para'),r=document.createRange();r.selectNodeContents(p);return p.getBoundingClientRect().right-r.getClientRects()[0].right<2})()`));
  await t.at(0, 0); const before = await n(`Docs.now().caretBox().left`); await t.key('ArrowLeft'); await sleep(50);
  check('and the arrows go the way they point', (await n(`Docs.now().caretBox().left`)) < before && (await t.sel())[1] === 1, await t.sel());

  // Narrow.
  await t.open('# Title\n\nSome words that are long enough to fill more than one line on a phone.\n\n| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |');
  await t.size(390, 780, true); await sleep(300);
  check('a phone has no sideways scrolling', await n(`Docs.now().scroller.scrollWidth<=Docs.now().scroller.clientWidth&&document.documentElement.scrollWidth<=390`), await n(`[Docs.now().scroller.scrollWidth,Docs.now().scroller.clientWidth]`));
  await t.click('.docs-leaf p'); await t.type('Hi '); check('writing on it', (await t.lines()).some((l) => l.includes('Hi ')));
  await t.size(1360, 860); await sleep(300);
  check('and pages again when it is wide', await n(`!!document.querySelector('.docs-sheet')`));

  // Opened as a file from the disk, and a Word file taken in and given out.
  await t.c('Page.navigate', { url: `file://${WEB}/docs/index.html` }); await t.ready();
  check('it works as a file', (await t.screen()).join(' ').includes('A garden for the courtyard'));
  const word = Buffer.from(await (await D.exports.docx(D.format.write(D.read.markdown('# From Word\n\nHello')), 'x')).arrayBuffer()).toString('base64');
  await n(`Docs.page.take(new File([Uint8Array.from(atob('${word}'),c=>c.charCodeAt(0))],'My letter.docx'))`); await sleep(400);
  check('a Word file is opened', (await t.lines()).join('|') === 'From Word|Hello' && (await n(`document.querySelector('.docs-top input').value`)) === 'My letter', await t.lines());
  await click('More'); await click('Download as'); await click('Word'); await sleep(900);
  const out = D.format.read(await D.imports.docx(new Uint8Array(readFileSync(w.dir + '/My letter.docx'))));
  check('and saved as one again', out.blocks.map((b) => D.format.plain(b.runs)).join('|') === 'From Word|Hello');
  await n(`Docs.page.take(new File(['nonsense'],'broken.aldoc'))`); await sleep(200);
  check('a broken one leaves the open one alone', (await t.lines())[0] === 'From Word' && /document/.test(await n(`document.querySelector('.docs-says')?.textContent||''`)));
});
