// Saving, and what another computer saves while you work: typing, composing, dragging, taking back, closing, and saving that fails.
import { live, CTRL, sleep } from './live.mjs';
live('save', 7704, async (w) => {
  const p = await w.window(), { check, until, say } = w, J = (e) => p.js(`(()=>{const F=Slides.format,X=Slides.edit;${e}})()`);
  // A file as Drive gives it: it can fail and be slow, and another computer (`far`) works on the same one.
  await p.js(`(async()=>{const F=Slides.format,X=Slides.edit;document.getElementById('alone').remove();const at=document.createElement('div');at.style='position:fixed;inset:0';document.body.append(at);
    let d=F.make({});const s=X.newSlide(d,'content');s.id='s1';s.objects[0]={...s.objects[0],id:'t',text:F.text('Title')};s.objects[1]={...s.objects[1],id:'b',text:F.text('One','Two')};
    s.objects=[...s.objects,F.object({id:'r',kind:'shape',box:[600,300,120,80],a:{form:'rect',fill:'a1'},text:F.text('')})];
    d=X.insert(d,0,s);d.slides=d.slides.filter(x=>x.id==='s1');
    window.T={at,saves:[],fail:false,slow:20,stored:F.write(d),n:0};
    T.open=(o={})=>{T.file={name:'Test',readonly:false,read:async()=>T.stored,rename:async()=>{},save:async(b)=>{await new Promise(r=>setTimeout(r,T.slow));if(T.fail)throw new Error('No room.');T.stored=b;T.saves.push(b)},...o};T.ed=Slides.open(at,T.file,{});return T.ed.ready};
    T.deck=()=>F.read(T.stored);T.words=(b)=>Slides.text(b||T.stored);
    T.far=(f)=>{const base=T.stored,o=F.read(base),n=f(o);n.seen={...o.seen,far:++T.n};T.stored=Slides.merge(base,F.write(n),T.stored);T.ed.changed(T.stored)};
    T.put=(d,id,text)=>({...d,slides:d.slides.map(s=>({...s,objects:s.objects.map(x=>x.id===id?{...x,text:F.text(...text)}:x)}))});
    Slides.now=()=>T.ed.editor;await T.open()})()`);
  await until('it is open', () => p.js(`!!document.querySelector('.sl-slide .sl-o')`)); await sleep(150);
  const text = (id) => J(`return Slides.format.docs.plain(Slides.now().slide.objects.find(o=>o.id==='${id}').text.flatMap(p=>p.runs))`), words = () => p.js('T.words()'), saves = () => p.js('T.saves.length');
  check('nothing to save at first', !await p.js('T.ed.unsaved') && await saves() === 0);
  // Typing
  await p.click(await p.on(200, 200), { times: 2 }); await p.key('End', CTRL); await p.type(' and more'); check('there is something unsaved', await p.js('T.ed.unsaved'));
  await until('it is saved by itself', async () => /and more/.test(await words())); check('and then there is nothing', await until('settled', async () => !await p.js('T.ed.unsaved')));
  // While typing, the title is changed elsewhere, and so is the same text
  await p.type(' xx'); await p.js(`T.far(d=>T.put(d,'t',['Another title']))`); await p.type('yy'); await sleep(60);
  check('typing goes on where it was', /xxyy/.test(await text('b')), await text('b')); check('what the other one did is shown', /Another title/.test(await p.js(`document.querySelector('.sl-page').textContent`)));
  await p.js(`T.far(d=>{const b=d.slides[0].objects.find(o=>o.id==='b'),f=structuredClone(b.text);f[0].runs=[Slides.format.run('Zero '),...f[0].runs];return {...d,slides:d.slides.map(s=>({...s,objects:s.objects.map(x=>x.id==='b'?{...x,text:f}:x)}))}})`); await p.type('zz'); await sleep(60);
  check('both texts of one box', /^Zero One/.test(await text('b')) && /xxyyzz$/.test(await text('b')), await text('b'));
  await until('and in the file', async () => { const t = await words(); return /Another title/.test(t) && /Zero One/.test(t) && /xxyyzz/.test(t); });
  // Composing, as with an accent or Japanese
  await p.c('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await p.js(`T.far(d=>T.put(d,'t',['Third title']))`); check('nothing moves while composing', !/Third/.test(await text('t')));
  await p.c('Input.insertText', { text: '日' }); await until('then it comes', async () => /Third/.test(await text('t'))); check('with what was composed', /zz日$/.test(await text('b')), await text('b'));
  // Taking back only what is yours
  await p.key('z', CTRL); await p.key('z', CTRL); await sleep(60); check('undo keeps the edits of others', /^Zero/.test(await text('b')) && /Third/.test(await text('t')) && !/日/.test(await text('b')), [await text('b'), await text('t')]);
  await p.type(' on'); check('and you can go on typing', / on$/.test(await text('b')), await text('b')); await p.key('s', CTRL); await p.type('ly'); check('also after saving with the keys', / only$/.test(await text('b')), await text('b'));
  await p.key('Escape'); await p.key('Escape'); await sleep(50);
  // Dragging
  const q = await p.on(660, 340); await p.mouse('mouseMoved', ...q); await p.mouse('mousePressed', ...q); await p.mouse('mouseMoved', q[0] - 40, q[1], { buttons: 1, button: 'left' }); await p.mouse('mouseMoved', q[0] - 80, q[1], { buttons: 1, button: 'left' });
  await p.js(`T.far(d=>({...d,slides:d.slides.map(s=>({...s,objects:s.objects.map(o=>o.id==='r'?{...o,a:{...o.a,fill:'a2'}}:o)}))}))`); check('what comes while dragging waits', await p.js(`Slides.now().slide.objects.find(o=>o.id==='r').a.fill`) === 'a1');
  await p.mouse('mouseReleased', q[0] - 80, q[1]); await sleep(80); const r = JSON.parse(await p.js(`JSON.stringify(Slides.now().slide.objects.find(o=>o.id==='r'))`)); check('moved here and coloured there', r.box[0] < 560 && r.a.fill === 'a2', r);
  // The slide that is shown is removed elsewhere
  await p.key('m', CTRL); await sleep(80); await until('two slides are saved', () => p.js('T.deck().slides.length===2'));
  await p.js(`T.far(d=>({...d,slides:d.slides.slice(0,1)}))`); await sleep(60); check('the shown slide went away', await p.js('Slides.now().deck.slides.length') === 1 && !!await p.js(`document.querySelector('.sl-page .sl-o')&&1`));
  // Saving that fails
  await p.js('T.fail=true'); await p.click(await p.on(200, 200), { times: 2 }); await p.key('End', CTRL); await p.type(' kept'); await until('it says so', async () => /couldn’t be saved/.test(await p.js(`document.querySelector('.slides').textContent`)));
  check('and closing refuses', await p.js(`T.ed.close().then(()=>false,()=>true)`) && !!await p.js(`!!document.querySelector('.slides')`)); check('still unsaved', await p.js('T.ed.unsaved'));
  await p.js('T.fail=false'); await until('it tries again', async () => /kept/.test(await words()), 7000);
  // Closing right after typing, while saving is slow
  await p.js('T.slow=300'); await p.click(await p.on(200, 200), { times: 2 }); await p.key('End', CTRL); await p.type(' last'); await p.js('void T.ed.save()'); await p.type(' words'); await p.js('T.ed.close()'); check('closing saves everything', /last words/.test(await words()), await words()); check('and nothing is left', !await p.js(`!!document.querySelector('.slides')`));
  // Opened again: undo has nothing, the text is there
  await p.js('T.slow=5;void 0'); await p.js('T.open()'); await sleep(100); check('it is all there', /last words/.test(await text('b')));
  // Two decks open on one file, both typing
  await p.js(`(async()=>{T.a=T.ed;const two=document.createElement('div');two.style='position:fixed;left:-3000px;width:1200px;height:700px;top:0';document.body.append(two);T.b=Slides.open(two,{name:'x',readonly:false,read:async()=>T.stored,save:async(b)=>{T.stored=b;T.a.changed(b)}},{});await T.b.ready;T.file.save=async(b)=>{T.stored=b;T.b.changed(b)}})()`);
  await p.click(await p.on(200, 200), { times: 2 }); await p.key('End', CTRL);
  for (let i = 0; i < 12; i++) { await p.type('q'); await p.js(`(()=>{const e=T.b.editor,o=e.slide.objects.find(o=>o.id==='t'),X=Slides.edit,F=Slides.format;const d=T.put(e.deck,'t',['Third title '+'w'.repeat(${i + 1})]);e.apply(d)})()`); if (i % 3 === 0) await sleep(120); }
  await sleep(200); for (let i = 0; i < 6; i++) { await p.js('Promise.all([T.a.save(),T.b.save()]).then(()=>1)'); await sleep(40); }
  const [a, b] = await p.js(`[Slides.text(Slides.format.write(T.a.editor.deck)),Slides.text(Slides.format.write(T.b.editor.deck))]`); check('two at once end the same', a === b, [a, b]); check('with everything of both', a.includes('q'.repeat(12)) && a.includes('w'.repeat(12)), a);
  // Read only
  await p.js(`(async()=>{await T.a.close();await T.b.close();T.saves=[];await T.open({readonly:true})})()`); await sleep(100);
  await p.click(await p.on(200, 200), { times: 2 }); await p.type('nope'); await p.key('Delete'); await p.key('m', CTRL); await sleep(900); check('read only stays as it is', !/nope/.test(await words()) && await saves() === 0 && await p.js('T.ed.editor.deck.slides.length') === 1);
  await p.js(`T.far(d=>T.put(d,'t',['From afar']))`); await sleep(60); check('but shows what others do', /From afar/.test(await text('t'))); await p.shot('readonly');
  await p.js(`T.ed.changed(new Uint8Array([1,2,3]))`); await sleep(50); check('damage from elsewhere is said and changes nothing', /From afar/.test(await text('t')) && /can’t be read/.test(await p.js(`document.querySelector('.slides').textContent`)));
  // A damaged file, and one that is newer
  await p.js(`(async()=>{await T.ed.close();T.stored=new Uint8Array([9,9,9]);T.saves=[];T.r=null;await T.open().catch(e=>{T.r=e.message})})()`); await sleep(100); say('a damaged file says: ' + (await p.js(`T.r||T.at.textContent.slice(0,200)`))); check('and it is never written over', await saves() === 0);
});
