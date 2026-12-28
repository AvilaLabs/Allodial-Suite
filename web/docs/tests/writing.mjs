// The writing mode and the notes beside the text, in a browser.
//   node web/docs/tests/writing.mjs      SHOTS=folder also writes pictures
import { live, sleep, CTRL, ALT, SHIFT } from './live.mjs';

await live('writing', 7510, async (w) => {
  const t = await w.window(), { check } = w, n = (s) => t.js(s);
  const click = async (x, within) => { await t.click(t.button(x, within)); await sleep(80); }, line = async (i = 0) => (await t.lines())[i];
  const box = (q) => n(`(()=>{const e=${q.startsWith('(') ? q : `document.querySelector(${JSON.stringify(q)})`};if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`), caret = () => n(`(()=>{const b=Docs.now().caretBox();return [b.left,b.top]})()`);
  const cards = () => n(`[...Docs.now().doc.cards.values()]`), top = () => n(`Docs.now().scroller.scrollTop`), on = () => n(`!!Docs.now().around.writes`);
  const enter = async () => { await t.key('f', CTRL | SHIFT); await sleep(350); }, leave = async () => { await t.key('Escape'); await w.until('it is left', async () => !(await on())); await sleep(300); };
  const seen = (q) => n(`(()=>{const e=document.querySelector(${JSON.stringify(q)});return !!e&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})})()`);
  const honest = async (what) => check(`${what}: the page shows what the document says`, await n(`(()=>{const e=Docs.now(),F=Docs.format,all=[...document.querySelectorAll('.docs-edit .para')];return all.length>0&&all.every(p=>{const b=Docs.edit.get(e.doc,p.dataset.id);return b&&F.length(b.runs)>=p.to})})()`));

  // In and out.
  const LONG = '# A house by the sea\n\n' + Array.from({ length: 60 }, (_, i) => `Paragraph ${i} begins here. It has a second sentence, which goes on for a while so that it needs more than one line. And a third.`).join('\n\n');
  await t.open(LONG); await sleep(300); await t.at(30, 5, 30, 12); await sleep(200);
  const was = [await top(), await t.sel(), await caret()]; await t.shot('writing-0-before');
  await enter(); await t.shot('writing-1-light');
  check('nothing but the text', await n(`['.docs-bar','.docs-state','.docs-sheet','.docs-side','.docs-card','.docs-mini','.docs-slots'].every(q=>![...document.querySelectorAll(q)].some(e=>e.checkVisibility()))`));
  check('it has the whole window', JSON.stringify(await box('.docs')) === '[0,0,1360,860]', await box('.docs'));
  check('the browser is in full screen', await n(`document.fullscreenElement===Docs.now().root`));
  check('the same words are selected, at the same height', JSON.stringify(await t.sel()) === JSON.stringify(was[1]) && Math.abs((await caret())[1] - was[2][1]) < 12, [await t.sel(), was, await caret()]);
  const col = await box('.docs-edit .docs-leaf'); check('a column in the middle', Math.abs(col[0] + col[2] / 2 - 680) < 10 && col[2] > 550 && col[2] < 700, col);
  await leave(); check('Escape goes back to the same place to the pixel', Math.abs(await top() - was[0]) < 1 && JSON.stringify(await t.sel()) === JSON.stringify(was[1]) && await seen('.docs-bar'), [await top(), was]);
  check('and out of full screen', await n(`!document.fullscreenElement&&document.activeElement===Docs.now().edit`)); await honest('after it');
  await click('Writing mode', '.docs-bar'); await sleep(300); check('by the button too', await on());
  await n(`document.exitFullscreen()`); await w.until('leaving full screen leaves it', async () => !(await on()));
  await n(`Element.prototype.requestFullscreen=()=>Promise.reject(new TypeError('no'))`); await enter(); check('it works where full screen isn’t allowed', await on() && JSON.stringify(await box('.docs')) === '[0,0,1360,860]');

  // Writing in it.
  await t.at(1, 9); await t.type(' new'); check('typing', (await line(1)).startsWith('Paragraph new 0'), await line(1)); await sleep(250);
  check('typing sends the strip away', !(await n(`'awake' in Docs.now().root.dataset`))); await t.mouse('mouseMoved', 300, 300); await t.mouse('mouseMoved', 340, 320); await sleep(260); check('the mouse brings it back', await seen('.docs-strip'));
  await t.at(1, 0, 1, 9); await t.key('b', CTRL); check('Ctrl+B', await n(`Docs.now().doc.blocks[1].runs[0].a.b===1`)); check('no bar at the selection', !(await n(`!!document.querySelector('.docs-mini')`)));
  await t.key('/', CTRL); await sleep(80); check('all commands are there', await seen('.docs-palette')); await t.key('Escape'); await sleep(80); check('and Escape only closes those', await on());
  await t.at(5, 3); await t.type('changed '); const spot = await caret(); await leave(); check('after writing, the cursor is on the same height', Math.abs((await caret())[1] - spot[1]) < 14, [spot, await caret()]);
  await t.key('z', CTRL); check('undo goes on across it', !(await line(5)).includes('changed'));

  // Spelling and marks.
  await n(`(()=>{const e=Docs.now();Docs.tools.prefer('spelling',true);e.spell()})()`); check('spelling is marked before', await n(`Docs.now().edit.spellcheck`)); await enter(); check('and not in it', !(await n(`Docs.now().edit.spellcheck||Docs.now().marks`))); await leave(); check('and after it again', await n(`Docs.now().edit.spellcheck`)); await n(`Docs.tools.prefer('spelling',false)`);
  await t.open('One two three.\n\nFour.'); await t.at(0, 4, 0, 7); await t.key('s', CTRL | ALT); await t.type('five'); await t.key('s', CTRL | ALT); await t.at(1, 0, 1, 4); await n(`(()=>{const e=Docs.now(),o=Docs.edit.addComment(e.doc,e.sel,'Why?','M');e.apply(o)})()`); await enter();
  check('no marks of suggestions or comments', await n(`(()=>{const g=(q)=>getComputedStyle(document.querySelector('.docs-edit '+q)),i=g('.para').color;return g('.added').color===i&&g('.said').backgroundColor==='rgba(0, 0, 0, 0)'&&!document.querySelector('.docs-card')})()`)); await t.at(1, 2); await sleep(100); check('also with the cursor in one', !(await n(`!!document.querySelector('.docs-card')`))); await leave();

  // How it looks.
  await t.open(LONG); await sleep(200); await t.at(10, 5); await enter(); const bytes = await n(`Docs.format.write(Docs.now().doc).length`);
  await t.mouse('mouseMoved', 300, 300); await t.mouse('mouseMoved', 340, 320); await click('How it looks'); await t.shot('writing-2-panel');
  const h0 = (await box('.docs-edit .docs-leaf'))[2]; await click('Larger text'); check('larger letters, longer lines', (await box('.docs-edit .docs-leaf'))[2] > h0 * 1.08 && await n(`document.querySelector('.docs-steps b').textContent`) === '140%');
  await click('Serif', '.docs-writes'); check('another typeface', /Palatino|Iowan/.test(await n(`getComputedStyle(document.querySelector('.docs-edit .para')).fontFamily`)));
  check('lines are measured with it', await n(`(()=>{const e=Docs.now(),l=[...e.leaves.values()][0];return Math.abs(l.firstChild.getBoundingClientRect().height/e.scale-e.layout.pages[[...e.leaves.keys()][0]].h)<2})()`), await n(`(()=>{const e=Docs.now(),l=[...e.leaves.values()][0];return [l.firstChild.getBoundingClientRect().height/e.scale,e.layout.pages[[...e.leaves.keys()][0]].h]})()`));
  await click('Paper', '.docs-writes'); check('paper', await n(`getComputedStyle(Docs.now().scroller).backgroundColor`) === 'rgb(247, 244, 236)'); await t.shot('writing-3-paper');
  await click('Dark', '.docs-writes'); check('dark on a light computer', await n(`getComputedStyle(Docs.now().scroller).backgroundColor`) === 'rgb(23, 23, 23)');
  await click('Sentence', '.docs-writes'); await t.key('Escape'); await sleep(80); check('Escape closes the panel first', await on() && !(await seen('.docs-writes')));
  check('all but the sentence is dim', await n(`(()=>{const e=Docs.now(),p=[...document.querySelectorAll('.docs-edit .para')],me=p.find(x=>x.dataset.id===e.sel.h.id);return getComputedStyle(me).opacity==='1'&&[...CSS.highlights.get('docs-dim')].map(r=>r.toString()).join('').startsWith('It has')})()`)); await sleep(250); await t.shot('writing-4-dark-sentence');
  await t.at(10, 5, 12, 5); await sleep(60); check('not while something is selected', await n(`[...document.querySelectorAll('.docs-edit .para')].every(p=>!Docs.now().around.dims.textContent)`));
  check('it is never in the document', await n(`Docs.format.write(Docs.now().doc).length`) === bytes); await leave(); await enter(); check('it is remembered', await n(`Docs.now().root.dataset.tone+Docs.now().root.dataset.face`) === 'darkserif');
  // The line in the middle.
  await n(`Docs.now().around.writeLook({middle:true,dim:'',tone:'',face:'',size:1.25,count:true})`); await t.at(40, 3); await t.type('x'); await sleep(250); const mid = (await caret())[1]; for (let i = 0; i < 3; i++) await t.key('Enter'); await sleep(250); check('the line stays in the middle', Math.abs((await caret())[1] - mid) < 4 && mid > 300 && mid < 460, [mid, await caret()]);
  const s0 = await top(), p1 = await box('(document.querySelectorAll(".docs-edit .para")[document.querySelectorAll(".docs-edit .para").length-1])'); const vis = await n(`(()=>{const e=[...document.querySelectorAll('.docs-edit .para')].filter(x=>{const r=x.getBoundingClientRect();return r.top>600&&r.bottom<840})[0].getBoundingClientRect();return [e.left+100,e.top+12]})()`); await t.click(vis); await sleep(200); check('a click doesn’t move the paper', await top() === s0, [s0, await top(), p1]);
  check('the number of words', /^[\d,]+ words$/.test(await n(`document.querySelector('.docs-state').textContent`)) && await seen('.docs-state'), await n(`document.querySelector('.docs-state').textContent`));
  await leave(); check('and not after it', !(await n(`Docs.now().typewriter`))); await n(`Docs.tools.prefer('write',{})`);

  // Notes beside the text.
  await t.open(LONG); await sleep(200); await t.at(3, 5); await enter(); await t.key('n', CTRL | ALT); await sleep(220); await t.type('Check the tide'); await sleep(60);
  let c = await cards(); check('a note at the paragraph with the cursor', c.length === 1 && c[0].text === 'Check the tide' && c[0].at === await n(`Docs.now().doc.blocks[3].id`), c);
  const note = '.docs-note', by = async () => { const a = await box(note), b = await box(`(document.querySelector('.docs-edit [data-id="${c[0].at}"]'))`); return a && b && a[1] - b[1]; }, far = await by();
  await t.key('Escape'); check('Escape goes back to the text, not out', await on() && await n(`document.activeElement===Docs.now().edit`));
  await t.shot('writing-5-note'); await t.at(1, 0); for (let i = 0; i < 3; i++) await t.key('Enter'); await sleep(100); check('it stays with its paragraph', Math.abs(await by() - far) < 1, [far, await by()]);
  const g = await n(`(()=>{const r=document.querySelector('.docs-note .grip').getBoundingClientRect();return [r.left+10,r.top+10]})()`); await t.drag(g, [g[0] - 900, g[1] + 130]); await sleep(80); c = await cards(); let a = await box(note); check('pulled to the other side', a[0] < 200 && !c[0].edge && c[0].x < 0, [a, c]);
  await t.key('z', CTRL); await sleep(60); c = await cards(); check('undo takes it back', c[0].edge === 'end'); await t.key('y', CTRL); await sleep(60);
  await click('Draw', note); check('pens', await seen('.docs-note .pens')); const d = await box('.docs-note .body'); await t.drag([d[0] + 30, d[1] + 50], [d[0] + 150, d[1] + 110], 20); await t.drag([d[0] + 30, d[1] + 110], [d[0] + 150, d[1] + 60], 20); await click('Red', note); await t.drag([d[0] + 60, d[1] + 125], [d[0] + 160, d[1] + 125], 20); c = await cards(); check('three lines', c[0].strokes?.length === 3 && c[0].strokes[2].startsWith('red 7 ') && c[0].text === 'Check the tide', c); await t.shot('writing-6-drawing'); check('and they can be seen where they were drawn', await n(`(()=>{const p=document.querySelector('.docs-note .ink path'),r=p.getBoundingClientRect();return Math.abs(r.left-${d[0] + 30})<6&&Math.abs(r.top-${d[1] + 50})<6&&getComputedStyle(p).stroke!=='none'})()`), await n(`(()=>{const p=document.querySelector('.docs-note .ink path'),r=p.getBoundingClientRect(),s=document.querySelector('.docs-note .ink').getBoundingClientRect();return [r.left,r.top,r.width,s.left,s.top,s.width,s.height,getComputedStyle(p).stroke,${d[0]},${d[1]}]})()`));
  await click('Rubber', note); await t.drag([d[0] + 90, d[1] + 115], [d[0] + 90, d[1] + 140], 6); check('the rubber takes the red one', (await cards())[0].strokes.length === 2); await t.key('Escape'); check('Escape puts the pen away', !(await seen('.docs-note .pens')) && await on()); await t.key('Escape');
  await t.mouse('mouseMoved', d[0] + 20, d[1] + 20); await click('Colour and more', note); await click('Blue', '.docs-menu'); await t.mouse('mouseMoved', d[0] + 21, d[1] + 21); await click('Colour and more', note); await click('See through', '.docs-menu'); c = await cards(); check('blue and see-through', c[0].color === 'blue' && c[0].clear === 1, c);
  const gg = await n(`(()=>{const r=document.querySelector('.docs-note .grip').getBoundingClientRect();return [r.left+10,r.top+10]})()`); await t.drag(gg, [gg[0] + 420, gg[1] + 40]); await sleep(80); a = await box(note); const under = await n(`document.elementFromPoint(${a[0] + 100},${a[1] + 110}).closest('.docs-edit')!==null`); check('the text under it can still be reached', under); await t.key('Escape'); await t.shot('writing-7-over-the-text');
  // The same by keys.
  const s0k = await box(note); await n(`document.querySelector('.docs-note .grip').focus()`); await t.key('ArrowRight'); await t.key('ArrowDown'); await sleep(60); const k1 = (await cards())[0], s1k = await box(note); check('arrow keys move it', s1k[0] - s0k[0] > 4 && s1k[0] - s0k[0] < 20 && s1k[1] > s0k[1], [s0k, s1k]);
  await n(`document.querySelector('.docs-note .corner').focus()`); await t.key('ArrowRight'); await t.key('ArrowDown'); await sleep(60); const k2 = (await cards())[0]; check('and size it', k2.w > k1.w && k2.h > (k1.h || 0), [k1, k2]);
  check('every button of it has a name', await n(`[...document.querySelectorAll('.docs-note button, .docs-note textarea, .docs-strip button')].every(b=>b.getAttribute('aria-label')||b.textContent.trim())`));
  await click('Fold', note); check('folded', (await box(note))[3] < 31 && (await cards())[0].fold === 1, [await box(note), await cards(), a, await n(`(()=>{const r=document.querySelector('.docs-note [data-do=fold]').getBoundingClientRect(),e=document.elementFromPoint(r.left+12,r.top+12);return e.className+e.tagName+[r.left,r.top]})()`)]); await click('Unfold', note);
  await t.key('h', CTRL | ALT); await sleep(60); check('one key hides them all', !(await seen(note))); await t.key('h', CTRL | ALT); await sleep(60); check('and brings them back', await seen(note));
  // The paragraph goes, and comes back.
  const home = (await cards())[0].at, i = await n(`Docs.now().doc.blocks.findIndex(b=>b.id==='${home}')`); await t.at(i - 1, await n(`Docs.format.length(Docs.now().doc.blocks[${i - 1}].runs)`), i, await n(`Docs.format.length(Docs.now().doc.blocks[${i}].runs)`)); await t.key('Delete'); await sleep(60); check('its paragraph is deleted, the note is not', (await cards())[0].at === await n(`Docs.now().doc.blocks[${i - 1}].id`) && await seen(note), await cards()); await t.key('z', CTRL); await sleep(60); check('undo puts it where it was', (await cards())[0].at === home);
  check('what was typed is one step to take back', await n(`Docs.now().undos.filter(u=>u.how.startsWith('note ')).length`) <= 3);

  // Outside of the writing mode.
  await leave(); check('outside it is a small sign', !(await seen(note)) && await seen('.docs-sign')); await t.shot('writing-8-sign'); await t.click('.docs-sign'); await sleep(200); check('which opens it', await seen(note)); await t.shot('writing-9-open'); await t.key('Escape'); await click('Fold', note); check('and folds away', !(await seen(note)) && await seen('.docs-sign'));
  await t.key('n', CTRL | ALT); await sleep(200); await t.key('Escape'); await sleep(80); check('an empty note doesn’t stay', (await cards()).length === 1, await cards());
  await t.key('/', CTRL); await sleep(60); await t.type('tide'); await sleep(60); await t.key('Enter'); await sleep(200); check('found among the commands', await n(`document.activeElement?.closest('.docs-note')!==null`), await n(`document.activeElement.className+' '+document.activeElement.tagName+Docs.now().around.pinned.size`)); await t.key('Escape');
  check('never on paper', await n(`(()=>{const u=Docs.now().around,p=u.sheets(),s=p.innerHTML;u.unprint();return !/tide|docs-note|docs-sign/.test(s)})()`));
  const loads = await n(`(async()=>{const b=Docs.format.write(Docs.now().doc),o={};for(const k of ['md','html','txt','docx']){const u=new Uint8Array(await (await Docs.exports[k](b,'x')).arrayBuffer());let s='';if(k==='docx'){for(const [f,get] of await Zip.unzip(u))s+=f+new TextDecoder().decode(await new Response(await get()).arrayBuffer())}else s=new TextDecoder().decode(u);o[k]=[s.includes('Paragraph 7'),s.includes('tide')]}return o})()`);
  check('never in what is downloaded', ['md', 'html', 'txt', 'docx'].every((k) => loads[k][0] && !loads[k][1]), loads);
  check('unless you ask for them', (await n(`Docs.now().around.cardText()`)).includes('Check the tide'));
  check('it reads back the same', await n(`(()=>{const F=Docs.format,b=F.write(Docs.now().doc),c=F.write(F.read(b));return b.length===c.length&&b.every((x,i)=>x===c[i])})()`));
  // Somebody else writes in the same note.
  await n(`(()=>{const e=Docs.now(),F=Docs.format,d=e.doc,c=[...d.cards.values()][0];e.changed(F.write({...d,cards:new Map([[c.id,F.card({...c,text:c.text+' and the wind'})]]),seen:{...d.seen,other:1}}))})()`); await sleep(80); check('what another computer wrote in it', (await cards())[0].text === 'Check the tide and the wind', await cards());
  // Printing from the writing mode gives the same pages.
  const paper = `(()=>{const u=Docs.now().around,p=u.sheets(),s=[...p.querySelectorAll('.docs-page')].map(e=>e.innerText).join('|');u.unprint();return s})()`, one = await n(paper); await n(`Docs.tools.prefer('write',{face:'mono',size:1.8})`); await enter(); check('printing is the same from inside', await n(paper) === one && one.length > 100); await leave(); await n(`Docs.tools.prefer('write',{})`);

  // A strange note does nothing bad.
  await n(`(()=>{const F=Docs.format,s='{"aldoc":2}\\n{"id":"a","text":["Hi"]}\\n{"card":"x","at":"nowhere","text":"<img src=x onerror=window.hit=1>","color":"zzz","w":99999,"strokes":["evil 5 1 1 2 2"]}\\n\\n';Docs.page.show(new TextEncoder().encode(s),'x')})()`); await sleep(300); await t.click('.docs-sign'); await sleep(200); check('what is in a note is only text', !(await n(`window.hit`)) && await n(`document.querySelector('.docs-note textarea').value.startsWith('<img')`));

  // Docs' own page says what a Word file had that isn't there.
  await n(`(async()=>{const x='<w:document xmlns:w="w" xmlns:c="c"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:p><w:r><w:drawing><c:chart/></w:drawing></w:r></w:p></w:body></w:document>',b=await Zip.zip([{name:'word/document.xml',data:x}]);window.wordFile=new File([b],'a.docx');await Docs.page.take(wordFile)})()`); await sleep(300);
  check('it says what was left out', await n(`[...document.querySelectorAll('dialog[open] .docs-left li')].map(e=>e.textContent).join()`) === '1 chart'); await t.shot('writing-14-left'); await click('All right', 'dialog'); check('and the document is there', (await line()) === 'Hello' && !(await seen('dialog')));

  // Dark, and a phone.
  await t.look(true); await t.open(LONG); await t.at(2, 5); await enter(); await t.key('n', CTRL | ALT); await sleep(200); await t.type('In the dark'); await sleep(100); await t.shot('writing-10-dark'); await t.key('Escape'); await leave(); await t.look(false);
  await n(`{const was=Element.prototype.animate;window.moves=0;Element.prototype.animate=function(...a){moves++;return was.apply(this,a)}}`); const moves = async () => { await n(`{window.moves=0}`); await enter(); await t.key('n', CTRL | ALT); await sleep(200); await t.key('Escape'); await leave(); return n(`moves`); };
  const some = await moves(); await t.look(false, true); const none = await moves(); check('things move, and nothing does for those who don’t want it', some >= 3 && none === 0, [some, none]); await t.look(false);
  await t.c('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await sleep(200);
  await enter(); await sleep(200); await t.shot('writing-11-phone'); check('a phone: the text fits', await n(`document.documentElement.scrollWidth<=390&&Docs.now().scroller.scrollWidth<=390`)); check('a phone: a note is a sign', await seen('.docs-sign'));
  await t.click('.docs-sign'); await sleep(200); a = await box(note); check('a phone: and opens on the screen', a[0] >= 0 && a[0] + a[2] <= 390, a); await t.shot('writing-12-phone-note'); await t.mouse('mouseMoved', 100, 500); await t.mouse('mouseMoved', 140, 520); await sleep(100); await click('How it looks'); a = await box('.docs-writes'); check('a phone: the panel fits', a && a[0] >= 0 && a[0] + a[2] <= 390 && a[1] + a[3] <= 780, a); await t.shot('writing-13-phone-panel');
});
