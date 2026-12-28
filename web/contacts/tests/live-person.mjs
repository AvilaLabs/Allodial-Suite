// Adding and changing somebody with real keys, while another computer writes, and when saving fails.
import { live, book, sleep } from './live.mjs';
await live('person', 7852, async (w) => {
  const p = await w.window(), b = book(p); await p.js('page.shown'); await b.fresh();
  w.check('an empty book says what to do', /Nobody is in this book yet/.test(await b.text('.alc-none'))); await b.button('Add somebody'); await sleep(60);
  w.same('the first name waits for typing', await b.focus(), 'First name');
  await p.type('Ana María Ruiz'); await p.key('Tab'); await sleep(40); w.same('a whole name is cut into its parts', await p.js(`[...page.app.form.names].map(([k,i])=>[k,i.value])`), [['first', 'Ana'], ['middle', 'María'], ['last', 'Ruiz']]);
  await b.field('Phone'); await p.type('+34 600 123 456'); await p.key('Enter'); w.same('Enter goes on', await b.focus(), 'Email'); await p.type('ana@example.org'); await b.button('Birthday'); await sleep(200);
  await p.js(`(()=>{const s=document.querySelector('.alc-month');s.value='2';s.dispatchEvent(new Event('input',{bubbles:true}))})()`); await b.field('Day'); await p.type('30'); w.check('a day that doesn’t exist is told', await p.js(`!document.querySelector('.alc-warn').hidden`)); await p.key('Backspace'); await p.key('Backspace'); await p.type('29'); await b.field('Year, if you know it'); await p.type('1992');
  await b.button('Note'); await p.type('Likes tea'); await b.button('Address'); await sleep(200); await b.field('Street'); await p.type('Calle 1'); await b.field('City'); await p.type('Madrid');
  await p.click(`([...document.querySelectorAll('.alc-add button')].find((x)=>x.textContent==='More'))`); await b.menu('A field of your own'); await sleep(200); await p.type('Shoes'); await b.field('Own field'); await p.type('38');
  await p.key('Enter', 2); await sleep(80);
  const ana = await b.person('Ana María Ruiz'), v = (k) => ana[k]?.map((x) => x.slice(1));
  w.same('everything is there', [ana.name, v('tel'), v('mail'), v('date'), v('addr'), v('own'), ana.note], [{ first: 'Ana', middle: 'María', last: 'Ruiz' }, [['mobile', '+34 600 123 456']], [['', 'ana@example.org']], [['birthday', '1992-02-29']], [['home', { street: 'Calle 1', city: 'Madrid' }]], [['Shoes', '38']], 'Likes tea']);
  w.same('links only as they should be', await p.js(`[...document.querySelectorAll('.alc-person a')].map((a)=>a.getAttribute('href'))`), ['tel:+34600123456', 'mailto:ana@example.org', 'tel:+34600123456', 'mailto:ana@example.org']);
  await p.key('z', 2); await sleep(50); w.same('adding is one step', await p.js('page.app.book.doc.people.size'), 0); await p.key('y', 2); await sleep(50); w.same('and comes back', await p.js('page.app.book.doc.people.size'), 1);
  await p.key('n', 1); await sleep(50); await p.key('Escape'); w.same('an empty new one leaves nothing', await p.js('page.app.book.doc.people.size'), 1);

  await b.go('Ana María Ruiz'); await p.key('F2'); await sleep(50); await b.field('Note'); await p.key('End', 2); await p.type(' and cake'); await b.button('Cancel'); await sleep(50); w.same('cancelled', (await b.person('Ana María Ruiz')).note, 'Likes tea');
  await p.key('F2'); await sleep(50); await b.button('Take out email'); await p.key('Escape'); await sleep(50); w.same('taken out', (await b.person('Ana María Ruiz')).mail, undefined);

  // The end of an email that is pasted
  await p.key('n', 1); await sleep(50);
  await p.js(`(()=>{const d=new DataTransfer();d.setData('text/plain','Best regards\\nBo Lind\\nCarpenter\\nLind & Daughters Ltd.\\nM: +46 70 174 06 05\\nbo@example.com\\nSee you on Monday');document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`); await sleep(80);
  w.same('is shown first', await p.js(`[...document.querySelectorAll('.alc-foundline')].map((r)=>[r.children[0].checked,r.children[1].value,r.children[2].value])`), [[true, 'name', 'Bo Lind'], [true, 'work.title', 'Carpenter'], [true, 'work.company', 'Lind & Daughters Ltd.'], [true, 'tel', '+46 70 174 06 05'], [true, 'mail', 'bo@example.com'], [false, 'note', 'See you on Monday']]);
  await p.shot('signature'); w.check('and nothing is in the book yet', !(await b.person('Bo Lind'))); await b.button('Fill in'); await sleep(80); await b.button('Done'); await sleep(50);
  const bo = await b.person('Bo Lind'); w.same('then filled in', [bo.work[0][2], bo.tel[0].slice(1), bo.mail[0].slice(1), bo.note], [{ company: 'Lind & Daughters Ltd.', title: 'Carpenter' }, ['mobile', '+46 70 174 06 05'], ['work', 'bo@example.com'], undefined]);

  // Another computer saves while somebody types
  const other = (f) => p.js(`(()=>{const F=Contacts.format,a=page.app,d=F.read(F.write(a.book.doc)),x=[...d.people.values()].find((q)=>q.name.last==='Lind');const put=(c)=>d.people.set(x.id,F.with(x,c));(${f})(x,put,d,F);d.seen={...d.seen,other:(d.seen.other||0)+1};page.now.program.changed(F.write(d))})()`);
  await b.go('Bo Lind'); await p.key('F2'); await sleep(50); await p.js(`page.app.book.save()`); await b.field('Phone'); await p.key('a', 2); await p.type('111');
  await other(`(x,put)=>put({tel:[{...x.tel[0],value:'222'}],note:'from elsewhere',name:{...x.name,nick:'Bobo'}})`).catch((e) => w.check('it is taken in', false, e.message)); await sleep(60);
  w.same('what is typed stays under the fingers', [await b.focus(), await p.js('document.activeElement.value')], ['Phone', '111']); await p.type('5'); await sleep(40);
  const now = await b.person('Bo Lind'); w.same('and both are there', [now.tel.map((x) => x[2]).sort(), now.note, now.name.nick], [['1115', '222'], 'from elsewhere', 'Bobo']);
  await b.field('Note'); await p.key('Home', 2); await p.type('mine '); await other(`(x,put)=>put({note:x.note+'\\nand theirs'})`); await sleep(40); await p.type('too '); await sleep(40); w.same('a note that two write in', [(await b.person('Bo Lind')).note, await p.js('document.activeElement.value')], ['mine too from elsewhere\nand theirs', 'mine too from elsewhere\nand theirs']);
  await b.field('First name'); await p.key('a', 2); await p.type('Bosse'); await p.js(`page.app.book.save()`); await sleep(60); await b.button('Done');
  // The other one knew nothing of this change, so both names are kept
  await p.js(`(()=>{const F=Contacts.format,a=page.app,old=a.book.had.at(-2),d=F.read(F.write(old)),x=[...d.people.values()].find((q)=>q.name.last==='Lind');d.people.set(x.id,F.with(x,{name:{...x.name,first:'Bjorn'}}));d.seen={...old.seen,third:1};page.now.program.changed(F.write(d))})()`); await sleep(80);
  w.check('two names for one person', /First name could also be Bosse/.test(await b.text('.alc-also')), await b.text('.alc-also')); await b.button('Use this'); await sleep(50); w.same('and you choose', await p.js(`(()=>{const x=[...page.app.book.doc.people.values()].find((q)=>q.name.last==='Lind');return [x.name.first,x.also]})()`), ['Bosse', []]);
  // Deleted elsewhere while it is edited here
  await b.go('Bosse Lind'); await p.key('F2'); await sleep(40); await b.field('Phone'); await p.type('9'); await p.js(`(()=>{const F=Contacts.format,a=page.app,old=a.book.had.at(-1),d=F.read(F.write(old));for(const x of d.people.values())if(x.name.last==='Lind')d.people.delete(x.id);d.seen={...old.seen,fourth:1};page.now.program.changed(F.write(d))})()`); await sleep(60); await b.button('Done'); w.check('deleted there and edited here stays', !!(await b.person('Bosse Lind')));

  // Saving
  await b.fresh('Contacts.sample()', `{save:async(b)=>{window.tries=(window.tries||0)+1;if(window.full)throw new Error('The disk is full.');window.got=b},pause:0}`);
  await p.js(`window.full=true`); await b.go('Bo Lindqvist'); await b.button('Favourite'); await sleep(1100); w.check('a failed save is told', /couldn’t be saved. The disk is full/.test(await b.toast()) && await p.js('page.now.program.unsaved'), await b.toast());
  w.check('and closing doesn’t lose it', await p.js(`page.now.program.close().then(()=>false,(e)=>/couldn’t be saved/.test(e.message))`) && await p.js(`!!document.querySelector('.alc')`)); await p.js(`window.full=false`); await p.js(`page.now.program.save()`); w.check('later it works', await p.js(`!page.now.program.unsaved&&[...Contacts.format.read(got).people.values()].find((x)=>x.name.first==='Bo').star===1`));
  await b.fresh('Contacts.sample()', '{readonly:true}'); await b.go('Bo Lindqvist'); await p.key('F2'); await p.key('Delete'); w.same('only for reading', [await p.js(`!!page.app.form`), (await b.names()).length, await p.js(`[...document.querySelectorAll('button')].filter((b)=>/^(Add|Edit|Import|New label|Delete$)/.test(b.getAttribute('aria-label')||b.textContent)).length`)], [false, 31, 0]);
  await p.js(`page.now.program.close()`); await p.js(`(async()=>{const m=document.createElement('div');document.body.append(m);const s=Contacts.open(m,{name:'x',read:async()=>new TextEncoder().encode('nothing'),save:async()=>{}},{});await s.ready.catch(()=>{});window.said=m.innerText;await s.close()})()`); w.same('something else says what it is', await p.js('said'), 'This isn’t an address book, or it is damaged.');
});
