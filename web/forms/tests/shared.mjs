// Two computers with the same form, saving that fails, and files that are damaged. node web/forms/tests/shared.mjs
import { live, sleep } from './live.mjs';

await live('shared', 7755, async (w) => {
  const p = await w.window(); await p.js('page.shown'); await p.dark(false);
  const key = async (k, m) => { await p.key(k, m); };
  // Another computer, without a window: what it saves goes through the same merging as in Drive.
  await p.js(`window.far=(change)=>{const had=page.now.file.bytes,d=Forms.read(had),n=change(d);n.seen={...n.seen,['20260101far']:(n.seen['20260101far']||0)+1};return page.now.file.bytes=Forms.write(n)}`);
  const first = await p.js('Forms.listed(page.app.doc.items)[0][0]'), second = await p.js('Forms.listed(page.app.doc.items)[1][0]');

  await p.click('.alf-card:nth-child(1) .alf-edit'); await sleep(200); await p.type(' and'); await p.js('page.now.program.save()'); await p.type(' where');
  await p.js(`page.now.program.changed(far((d)=>{let n=Forms.edit.setItem(d,${JSON.stringify(second)},{title:'Will you be there?'});n=Forms.edit.addItem(n,{...Forms.edit.fresh('short'),title:'From afar'},0,'farfarfar1').doc;return Forms.edit.addAnswer(n,{[${JSON.stringify(first)}]:'Far'},Date.now(),'faranswer00000001')}))`);
  w.same('what is typed stays, and the cursor with it', await p.js('[document.activeElement.value,document.activeElement.selectionStart,document.activeElement.dataset.k]'), ['Your name and where', 19, `${first}:title`]);
  await p.type(' from'); w.same('both are in it', await p.js(`(()=>{const d=page.app.doc,L=Forms.listed(d.items);return [L[0][1].title,d.items[${JSON.stringify(first)}].title,d.items[${JSON.stringify(second)}].title,Object.keys(d.answers).length]})()`), ['From afar', 'Your name and where from', 'Will you be there?', 9]);
  await key('z', 2); await key('z', 2); w.same('undo takes back only what was done here', await p.js(`(()=>{const d=page.app.doc;return [d.items[${JSON.stringify(first)}].title,d.items[${JSON.stringify(second)}].title,!!d.items.farfarfar1,Object.keys(d.answers).length]})()`), ['Your name', 'Will you be there?', true, 9]);
  await p.js('page.now.program.save()'); w.same('and it is saved so', await p.js('(()=>{const d=Forms.read(page.now.file.bytes);return [Object.keys(d.answers).length,!!d.items.farfarfar1]})()'), [9, true]);

  // The same back and forth many times, while somebody types.
  await p.js(`page.app.builder.open(${JSON.stringify(first)})`); await p.js(`(()=>{let i=0;window.busy=setInterval(()=>{if(++i>30){clearInterval(busy);window.over=1;return}page.now.program.changed(far((d)=>Forms.edit.addAnswer(d,{[${JSON.stringify(first)}]:'n'+i},Date.now()+i,'farmany'+String(i).padStart(9,'0'))))},25)})()`);
  const words = ' quite a long title that somebody types without looking up'; for (const c of words) { await p.type(c); await sleep(12); } await w.until('they are done', () => p.js('window.over')); w.same('not a letter is lost', await p.js('document.activeElement.value'), 'Your name' + words); w.same('nor an answer', await p.js('Object.keys(page.app.doc.answers).length'), 39);
  await p.js('page.now.program.save()'); await p.js('page.now.program.save()'); w.check('nothing is left to save', !(await p.js('page.now.program.unsaved')));

  // The place on the page.
  await p.key('Escape'); await p.js('page.app.stage.scrollTop=900'); const y = () => p.js(`document.querySelector('[data-id="${third}"]').getBoundingClientRect().top`), third = await p.js('Forms.listed(page.app.doc.items)[5][0]'), calm = async () => { let a = await y(); for (let i = 0, same = 0; i < 60 && same < 5; i++) { await sleep(40); const b = await y(); same = b === a ? same + 1 : 0; a = b; } return a; }, y0 = await calm(); await p.js(`page.now.program.changed(far((d)=>Forms.edit.addItem(d,{...Forms.edit.fresh('long'),title:'Above'},0,'farfarfar2').doc))`); const y1 = await calm(); w.check('what you look at stays where it is', Math.abs(y1 - y0) < 2, [y0, y1]);

  // Saving fails for a while.
  await p.js('(()=>{const f=page.now.file;f.good=f.save;f.save=async()=>{throw new Error("No space.")}})()'); await p.js('page.app.apply(Forms.edit.setForm(page.app.doc,{title:"Not yet"}))'); await p.js('page.now.program.save()'); w.check('it says so', await p.js('document.querySelector(".toast").innerText.includes("No space.")')); w.check('it doesn’t close', await p.js('page.now.program.close().then(()=>false,()=>true)')); w.check('it is still open and unsaved', await p.js('page.now.program.unsaved && !!document.querySelector(".alf-stage")'));
  await p.js('page.now.file.save=page.now.file.good'); await p.js('page.now.program.close()'); w.same('then it closes, saved', await p.js('[Forms.read(page.now.file.bytes).form.title,!!document.querySelector(".alf"),page.now.program.unsaved]'), ['Not yet', false, false]); await p.js('page.now.program.close()');

  // Two windows that show the same form on one computer, each with its own changes to one question.
  w.same('the same text changed on both', await p.js(`(async()=>{const mk=(b)=>{const el=document.createElement('div');el.style.height='400px';document.body.append(el);const f={name:'x',readonly:false,b,read:async()=>f.b,save:async(x)=>{f.b=x},rename:async()=>{}};return [f,Forms.open(el,f)]};const s=Forms.write(Forms.sample()),[a,A]=mk(s),[b,B]=mk(s);await A.ready;await B.ready;const id=Forms.listed(A.app.doc.items)[0][0];
    A.app.apply(Forms.edit.setItem(A.app.doc,id,{title:'One'}));B.app.apply(Forms.edit.setItem(B.app.doc,id,{title:'Two'}));await A.save();await B.save();for(let i=0;i<4;i++){a.b=b.b;await A.changed(b.b);await A.save();b.b=a.b;await B.changed(a.b);await B.save()}
    const t=[A.app.doc,B.app.doc].map((d)=>[d.items[id].title,Object.values(d.kept).map((k)=>k.text)]);const same=Forms.sameBytes(a.b,b.b);A.app.settings();const left=document.querySelector('dialog').innerText.includes('Left over from two computers');document.querySelector('dialog').close();await A.close();await B.close();return [same,JSON.stringify(t[0])===JSON.stringify(t[1]),[t[0][0],...t[0][1]].sort(),left]})()`), [true, true, ['One', 'Two'], true]);

  // An older version, to look at only.
  await p.js('page.show(Forms.write(Forms.sample()),"Older",{readonly:true})'); await sleep(200); w.check('nothing can be changed', await p.js('!document.querySelector(".alf-area, .alf-edit, .alf-grip, .alf-adder, [data-k=collect], [data-k=undo], [data-k=settings]")')); await p.shot('older'); await p.click('[data-k="chip:got"]'); w.check('the answers neither', await p.js('!document.querySelector("[data-k=taking], [data-k=take], [data-k=more]") && document.querySelector(".alf-results").innerText.startsWith("8 answers")'));

  // Files that can't be read.
  const bad = async (js) => { await p.js(`page.show(${js},"Bad").catch(()=>{})`); await sleep(80); return p.js('document.querySelector(".alf").innerText'); };
  const a = await bad('new TextEncoder().encode("nonsense")'); w.check('nonsense', a.includes('can’t be opened'), a); w.check('it is never written over', await p.js('page.now.program.save().then(()=>new TextDecoder().decode(page.now.file.bytes)==="nonsense" && !page.now.program.unsaved)')); const b = await bad('new TextEncoder().encode(new TextDecoder().decode(Forms.blank()).replace(/"version":1/,\'"version":2\'))'); w.check('from a newer program', /newer/i.test(b), b);
  const c = await bad('new Uint8Array()'); w.check('an empty file is an empty form', c.includes('Contact details'), c);
});
