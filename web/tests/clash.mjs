import { live, sleep, F, textOf, setText, atOnce, lettersAtOnce } from './live.mjs';
await live('clash', 7403, async (w) => {
  const A = await w.browser(), B = await w.browser(), a = await A.window(), b = await B.window(); await a.ready(); await b.ready();
  await a.add([['Letter.txt', 'Dear Ana,\nhello'], ['Pic.bin', 'v1']]); await a.safe(); await w.until('there', async () => (await b.names()).length === 2);
  // typing on while the other one saves
  await b.click(b.item('Letter.txt'), { times: 2, wait: 700 }); await b.js(`$('dialog.viewer textarea').focus()`);
  await b.js(`$('dialog.viewer textarea').setSelectionRange(99,99)`);
  await b.type(' from B'); 
  await setText(a, 'Letter.txt', 'Dear Ana,\nhello from A');
  await sleep(1300); await b.type(' again'); await sleep(1000); await b.type(' and more');
  await w.until('two versions are kept on A', () => a.js(`!!${F('Letter.txt')}.clash`), 12000);
  await w.until('and on B', () => b.js(`!!${F('Letter.txt')}.clash`), 8000);
  await sleep(2500);
  const both = async (p) => p.js(`(async()=>{const f=${F('Letter.txt')};return [(await real.open(f,cur(f))).text,(await real.open(f,f.clash)).text].sort()})()`);
  const [x, y] = [await both(a), await both(b)];
  w.check('nothing typed is lost', x.join('|') === 'Dear Ana,\nhello from A|Dear Ana,\nhello from B again and more', x);
  w.check('both see the same two', x.join() === y.join(), y);
  await b.shot('live-clash-typing'); 
  w.check('what is typed stays on the screen', await b.js(`$('dialog.viewer textarea').value`) === 'Dear Ana,\nhello from B again and more', await b.js(`$('dialog.viewer textarea')?.value`));
  await b.key('Escape'); await sleep(500);
  w.check('one file in the list', (await a.names()).join() === 'Letter.txt,Pic.bin', await a.names());
  await a.click(a.text('1 with two', '#foot'), { wait: 700 }); await a.shot('live-clash');
  await a.js(`[...document.querySelectorAll('dialog button')].filter(e=>/Keep this one/.test(e.textContent))[1].click()`); await sleep(500);
  await w.until('decided on B too', () => b.js(`!${F('Letter.txt')}.clash&&!${F('Letter.txt')}.waiting`));
  await a.safe(); await b.safe();
  w.check('the same text on both', await textOf(a, 'Letter.txt') === await textOf(b, 'Letter.txt'), [await textOf(a, 'Letter.txt'), await textOf(b, 'Letter.txt')]);
  // not text: both put something new
  const put = (p, t) => p.js(`(()=>{const f=${F('Pic.bin')};const o=real.withFile(new File(['${t}'],'Pic.bin'));change([[f,{body:o,size:o.size,ver:null}]],'edited')})()`);
  await Promise.all([put(a, 'from A!'), put(b, 'from B?!')]);
  await w.until('two versions of the other kind', () => b.js(`!!${F('Pic.bin')}.clash`), 12000);
  await b.click(b.text('1 with two', '#foot'), { wait: 700 }); await b.shot('live-clash-pic');
  await b.click(b.text('Keep both', 'dialog'), { wait: 700 });
  await w.until('two files on A', async () => (await a.names()).length === 3); console.log(await a.names());
  // deleted there while written here
  await a.click(a.item('Letter.txt'), { times: 2, wait: 700 }); await a.js(`$('dialog.viewer textarea').focus()`); await a.type('!!');
  await b.js(`remove([${F('Letter.txt')}.id])`); await sleep(4500);
  await w.until('what is written outlives deleting', async () => (await b.names()).includes('Letter.txt') && (await textOf(b, 'Letter.txt')).includes('!!'));
  await a.safe(); await b.safe();
  // Two windows of one computer and another computer at once.
  await a.key('Escape'); const c = await A.window(); await c.ready(); await w.until('the text is closed', () => a.js(`!$('dialog.viewer')`)); const windows = [a, b, c];
  await atOnce(w, windows); await lettersAtOnce(w, windows, 'doc'); await lettersAtOnce(w, windows, 'sheet');
  // What somebody is called, and which programs they put first, are in one file, and one doesn't undo the other.
  const NAMES = [['doc', 'sheet'], ['deck', 'mail']], field = '.mine input[type=text]', asks = (t) => w.until('one can say who one is', async () => (await t.js(`!!$('${field}')`)) || (await t.click('button.me', { wait: 300 }), false));
  const called = async (t, name) => { await asks(t); await t.js(`$('${field}').value=''`); await t.click(field); await t.type(name); await t.key('Enter'); };
  await called(a, 'Ana'); await w.until('the name is there', async () => (await Promise.all(windows.map((t) => t.js('Me.name()')))).every((x) => x === 'Ana'));
  for (let n = 0; n < 6; n++) { await Promise.all([called(a, `Ana ${n}`), (async () => { for (let i = 0; i < 4; i++) { await b.js(`void Me.setApps(${JSON.stringify(NAMES[i % 2])})`); await sleep(40); } })()]); await sleep(n % 2 ? 0 : 500); }
  await w.until('name and programs are both kept', async () => (await Promise.all(windows.map((t) => t.js(`Me.name()+' '+Me.apps()`)))).every((x) => x === 'Ana 5 deck,mail'));
  await sleep(1500); w.check('and stay', (await Promise.all(windows.map((t) => t.js(`Me.name()+' '+Me.apps()`)))).every((x) => x === 'Ana 5 deck,mail'), await Promise.all(windows.map((t) => t.js(`Me.name()+' '+Me.apps()`))));
  // One is changed while the other one is still being saved.
  await sleep(500); await asks(a);
  await a.js(`(async()=>{const e=$('${field}');for(let n=0;n<6;n++){Me.setApps(n%2?['deck','mail']:['doc','sheet']);await Promise.resolve();e.value='Bea '+n;e.dispatchEvent(new Event('change'));await new Promise((r)=>setTimeout(r,n*5))}})()`);
  await w.until('both are kept from one window too', async () => (await Promise.all(windows.map((t) => t.js(`Me.name()+' '+Me.apps()`)))).every((x) => x === 'Bea 5 deck,mail'), 10000);
});
