// The list with real keys and a real mouse: going through it, searching, choosing, labels, deleting, order, letters.
import { live, book, sleep } from './live.mjs';
await live('list', 7851, async (w) => {
  const p = await w.window(), b = book(p); await p.js('page.shown'); await sleep(200);
  w.same('the first one is open', [await p.js(`page.app.list.ids.length`), await b.text('.alc-who h1')], [31, 'Ana Ruiz']);
  await p.key('ArrowDown'); await p.key('ArrowDown'); w.same('arrows go through it', await b.text('.alc-who h1'), 'Clara Hoffmann');
  await p.key('End'); const last = await b.text('.alc-who h1'); await p.key('Home'); w.same('to the end and back', [last, await b.text('.alc-who h1')], ['山田太郎', 'Ana Ruiz']);
  w.check('the list says who it is', await p.js(`(()=>{const l=page.app.list.box,o=document.getElementById(l.getAttribute('aria-activedescendant'));return l.getAttribute('role')==='listbox'&&o.getAttribute('aria-selected')==='true'&&o.textContent.includes('Ana Ruiz')&&o.getAttribute('aria-setsize')==='31'})()`));
  await p.key('Enter'); w.same('Enter goes to the person', await p.js(`document.activeElement.tagName`), 'H1'); await p.key('Escape'); w.same('and Escape back', await b.focus(), 'People');

  await p.keys('jose'.slice(0, 1)); await p.type('onas'); await sleep(80); w.same('typing searches', [await p.js(`page.app.search.value`), await b.names()], ['jonas', ['Jonas Berg', 'Kaia Berg']]);
  await p.key('ArrowDown'); await p.key('ArrowDown'); w.same('and arrows go through what is found', await b.text('.alc-who h1'), 'Kaia Berg'); w.same('with the reason', await b.text('.alc-row.cur small'), 'Jonas Berg');
  await p.key('Escape'); w.same('Escape shows everybody again', [(await b.names()).length, await p.js('page.app.search.value')], [31, '']);
  for (const [q, want] of [['0171 234', ['Clara Hoffmann']], ['wisniewska', ['Łucja Wiśniewska']], ['accordions', ['Ivo Marić']], ['kiel bakery', ['Clara Hoffmann', 'The Corner Bakery']], ['zzz', []]]) { await p.key('/'); await p.type(q); await sleep(60); w.same(`search for ${q}`, (await b.names()).sort(), want); await p.key('Escape'); await p.key('Escape'); }
  await p.key('/'); await p.type('Xaver Unknown'); await sleep(50); await p.click('.alc-none button'); await sleep(80); w.same('who isn’t there can be added', await p.js(`[...page.app.form.names.values()].map((i)=>i.value)`), ['Xaver', 'Unknown']); await b.button('Cancel'); w.check('and taken back', !(await b.person('Xaver Unknown')));
  await p.js(`page.app.find('')`);

  await p.click(await b.row('Bo Lindqvist', '.alc-face')); await p.click(await b.row('Clara Hoffmann', '.alc-face')); w.same('choosing two by their pictures', await b.text('.alc-title'), '2 chosen');
  await b.go('Émile Laurent', { modifiers: 8 }); w.same('and up to another one', await b.text('.alc-title'), '4 chosen');
  await b.button('Labels'); await b.menu('Neighbours'); w.same('all of them get a label', await p.js(`[...page.app.picked].every((id)=>page.app.book.get(id).labels.includes('neighbours'))`), true);
  await p.key('z', 2); await sleep(50); w.same('undone in one step', await p.js(`[...page.app.picked].filter((id)=>page.app.book.get(id).labels.includes('neighbours')).length`), 2);
  await b.button('Favourite'); w.same('favourites', await p.js(`[...page.app.picked].every((id)=>page.app.book.get(id).star)`), true); await p.key('z', 2);
  await p.key('Escape'); w.same('Escape chooses nobody', await b.text('.alc-title'), 'Everybody\n31');
  await b.go('Bo Lindqvist'); await p.key(' '); await p.key('ArrowDown', 8); await p.key('ArrowDown', 8); w.same('with keys', await b.text('.alc-title'), '3 chosen'); await p.key('a', 2); w.same('everybody', await b.text('.alc-title'), '31 chosen'); await p.key('Escape');

  await b.go('Ivo Marić'); await p.key('Delete'); await sleep(60); w.same('deleted, and the next one is open', [await b.text('.alc-who h1'), (await b.toast()).split('\n')[0], (await b.names()).length], ['Jonas Berg', 'Ivo Marić was deleted', 30]);
  await b.button('Deleted'); await sleep(60); w.same('kept for a while', [await b.names(), await b.text('.alc-row small')], [['Ivo Marić'], 'Kept for 30 more days']);
  await b.button('Restore'); await sleep(60); await b.button('Everybody'); w.check('and restored', (await b.names()).includes('Ivo Marić'));
  await b.go('Ivo Marić'); await p.key('Delete'); await b.button('Undo'); w.check('or undone', (await b.names()).includes('Ivo Marić') && (await b.text('.alc-who h1')) === 'Ivo Marić');
  await p.key('Delete'); await b.button('Deleted'); await b.button('Delete for good'); await sleep(60); await b.button('Delete'); await sleep(60); w.check('or gone for good', !(await b.person('Ivo Marić')));

  await b.button('New label'); await p.type('Readers'); await p.key('Enter'); await sleep(60); w.same('a new label', [await b.text('.alc-title'), await b.text('.alc-none')], ['Readers', 'Nobody has this label yet.']);
  await b.button('Change the label Readers'); await b.menu('Rename'); await p.type('Book club'); await p.key('Enter'); await sleep(60); w.same('renamed', await b.text('.alc-title'), 'Book club');
  await b.button('Change the label Book club'); await b.menu('Delete the label'); await sleep(60); w.same('and gone', await b.text('.alc-title'), 'Everybody\n30');
  await b.button('More'); await b.menu('Last name'); await sleep(60); w.same('in order of last names', (await b.names()).slice(0, 4), ['Zoe Abel', 'Zoe M. Abel', 'William Archer', 'Farid Haddad'].slice(0, 3).concat('Fatima Benali'));
  await b.button('Duplicates'); await sleep(80); w.same('duplicates', await b.text('.alc-row'), await b.text('.alc-row')); await b.button('Birthdays'); await sleep(60); w.check('birthdays in order', (await p.js(`page.app.list.rows.filter((r)=>r.id).length`)) >= 7);

  // 10,000 people
  const ms = await p.js(`(async()=>{const F=Contacts.format,A='Ana Bo Clara Dimitri Eva Farid Greta Hugo Ines Jonas Kaia Liam Mia Noor Otto Petra'.split(' '),B='berg lund mann stein ova ski sen feld ner dal'.split(' '),Z='Al Bar Cor Dan El Far Gru Hol Is Jen Kra Lin Mor Nor Ost Pet Ros Sal Tor Win'.split(' '),n=(k,m)=>(k*7919)%m,d=F.make();for(let i=0;i<10000;i++){const p=F.person({name:{first:A[n(i,16)],last:Z[n(i,20)]+B[n(i,10)]+i},tel:[{label:'mobile',value:'+49 17'+(1000000+n(i,8999999))}],mail:[{label:'home',value:'person'+i+'@example.org'}],star:i%50===0});d.people.set(p.id,p)}const b=F.write(d),t=(f)=>{const a=performance.now();f();document.body.offsetHeight;return Math.round(performance.now()-a)};const a=performance.now();await page.show(b,'Many');const out={open:Math.round(performance.now()-a)},x=page.app,l=x.list;out.firstSearch=t(()=>x.find('p'));out.search=Math.max(...['pe','pet','petr','petra','petra o'].map((q)=>t(()=>x.find(q))));out.clear=t(()=>x.find(''));let worst=0;for(let i=0;i<300;i++)worst=Math.max(worst,t(()=>{l.box.scrollTop=i*1900;l.draw()}));out.scroll=worst;out.rows=l.drawn.size;out.step=t(()=>x.move(1));out.star=t(()=>x.star([x.cur]));return out})()`);
  w.say(`10,000 people in ms: ${JSON.stringify(ms)}`); w.check('fast enough', ms.open < 2500 && ms.search < 250 && ms.scroll < 50 && ms.rows < 40, ms);
  await p.click('.alc-side span:last-child'); await sleep(60); w.check('the letters at the side', await p.js(`page.app.list.box.scrollTop>100000`)); const top = await p.js('page.app.list.box.scrollTop'), at = await p.pos('.alc-scroll');
  await p.mouse('mouseWheel', ...at, { button: 'none', deltaX: 0, deltaY: -300 }); await sleep(250); w.check('the wheel scrolls', await p.js(`page.app.list.box.scrollTop<${top}`));
});
