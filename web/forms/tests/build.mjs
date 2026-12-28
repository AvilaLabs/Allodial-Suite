// Making a form with real keys and a real mouse. node web/forms/tests/build.mjs
import { live, sleep } from './live.mjs';

await live('build', 7751, async (w) => {
  const p = await w.window(); await p.js('page.shown'); await p.dark(false);
  const doc = (e) => p.js(`(()=>{const d=page.app.doc,L=Forms.listed(d.items);return ${e}})()`), titles = () => doc('L.map(([,o])=>o.title||"")'), shown = () => p.js('[...document.querySelectorAll(".alf-card")].map((c)=>c.querySelector(".alf-area, .alf-ask, h2")?.value ?? c.querySelector(".alf-ask, h2")?.firstChild.textContent)');
  const click = p.click; p.click = async (q, ...a) => { await sleep(260); if (typeof q === 'string') await p.js(`${q.startsWith('(') ? q : `document.querySelector(${JSON.stringify(q)})`}?.scrollIntoView({block:'nearest'})`); await click(q, ...a); }; // what slides there has to arrive first
  const at = () => p.js('document.activeElement.dataset.k || document.activeElement.className'), menu = async (text) => { await click(`([...document.querySelectorAll('.alf-menu button')].find((b)=>b.querySelector('span:not(.icon)').firstChild.textContent===${JSON.stringify(text)}))`); };
  const fresh = async () => { await p.js('page.show(Forms.blank(),"Untitled")'); await sleep(150); };

  // From nothing to a form, with the keyboard alone.
  await fresh();
  w.check('the title is ready to be written', (await at()) === 'form:title', await at());
  await p.type('Trip to the lake'); await p.key('Enter'); await p.type('In June'); w.same('title and description', await doc('[d.form.title,d.form.about]'), ['Trip to the lake', 'In June']);
  await w.until('the file is called like the form', () => p.js('page.now.file.name==="Trip to the lake"'));
  await p.key('Tab'); await p.key('Tab'); w.check('Tab gets to the button for a question', (await at()) === 'add', await at());
  await p.key('Enter'); await sleep(80); await p.keys('o'); await p.key('Enter'); await sleep(80); // One choice
  await p.type('How do you get there?'); await p.key('Enter'); await p.type('By train'); await p.key('Enter'); await p.type('By bicycle'); await p.key('Enter'); await p.type('On foot');
  w.same('options with Enter', await doc('Forms.listed(L[0][1].options).map(([,o])=>o.text)'), ['By train', 'By bicycle', 'On foot']);
  await p.key('ArrowUp', 1); w.same('Alt and an arrow moves an option', await doc('Forms.listed(L[0][1].options).map(([,o])=>o.text)'), ['By train', 'On foot', 'By bicycle']);
  w.check('the cursor goes with it', await p.js('document.activeElement.value==="On foot"'));
  await p.key('ArrowDown'); await p.key('Enter'); w.check('an empty line', (await doc('Forms.listed(L[0][1].options).length')) === 4); await p.key('Backspace'); w.same('Backspace takes it away again', [await doc('Forms.listed(L[0][1].options).length'), await p.js('document.activeElement.value')], [3, 'By bicycle']);
  await p.key('Enter', 2); await sleep(60); await p.type('And back?'); w.same('Ctrl+Enter adds a question of the same kind', await doc('L.map(([,o])=>[o.title,o.kind])'), [['How do you get there?', 'choice'], ['And back?', 'choice']]);
  await p.key('ArrowUp', 1); w.same('Alt and an arrow moves a question', await titles(), ['And back?', 'How do you get there?']);
  await p.key('z', 2); w.same('and undone', await titles(), ['How do you get there?', 'And back?']);
  await p.key('Escape'); w.check('Escape closes the question', await p.js('!document.querySelector(".alf-card.on") && document.activeElement.className==="alf-edit"'));
  await p.key('ArrowUp'); w.check('arrows go from one to the next', await p.js('document.activeElement.getAttribute("aria-label").includes("How do you")')); await p.key('Enter'); await sleep(50); w.check('Enter opens it', (await at())?.endsWith(':title'), await at());
  await p.key('Escape'); await p.key('Delete'); w.same('Delete takes it out', await titles(), ['And back?']); await p.key('z', 2); w.check('and undo brings it back', (await titles()).length === 2);
  for (let i = 0; i < 60; i++) await p.key('z', 2); w.same('everything can be undone', [await doc('L.length'), await doc('d.form.title||""')], [0, '']);
  for (let i = 0; i < 60; i++) await p.key('y', 2); w.same('and done again', [await titles(), await doc('d.form.title')], [['And back?'], 'Trip to the lake']); await p.key('z', 2);
  w.same('the page shows what the form is', await shown(), await titles());

  // Every kind.
  await fresh();
  for (const [name, kind] of [['Short text', 'short'], ['Long text', 'long'], ['One choice', 'choice'], ['Several choices', 'choices'], ['Dropdown', 'dropdown'], ['Scale', 'scale'], ['Stars', 'rating'], ['Grid', 'grid'], ['Number', 'number'], ['Email address', 'email'], ['Date', 'date'], ['Time', 'time']]) { await p.click('[data-k=add]'); await menu(name); await p.type(name); const l = await doc('L.at(-1)[1]'); if (l.kind !== kind || l.title !== name) w.check(name, false, l); }
  w.check('all twelve kinds', (await doc('L.length')) === 12); await p.key('Escape'); await sleep(250);
  w.check('no text runs out of a card', await p.js('[...document.querySelectorAll(".alf-card *")].every((e)=>e.getBoundingClientRect().right<=e.closest(".alf-card").getBoundingClientRect().right+1)')); await p.shot('kinds');

  // Dragging a question to another place, and an option.
  const ids = await titles(), grip = (i) => `.alf-card:nth-child(${i}) .alf-grip`; await p.js('page.app.stage.scrollTop=0');
  const a = await p.pos(grip(1)), b = await p.pos('.alf-card:nth-child(3)'); await p.drag(a, [a[0], b[1] + 60]); w.same('a dragged question', (await titles()).slice(0, 3), [ids[1], ids[2], ids[0]]); await sleep(250); w.same('the page agrees', await shown(), await titles());
  await p.key('z', 2); w.same('undone in one step', await titles(), ids); await sleep(250);
  await p.drag(await p.pos(grip(1)), [a[0], b[1] + 60], { mid: () => p.key('Escape') }); w.same('Escape while dragging leaves it', await titles(), ids);
  await sleep(400); await p.drag(await p.pos(grip(1)), [a[0], 850], { mid: () => sleep(1500) }); w.check('holding it at the edge scrolls on', (await titles()).indexOf(ids[0]) > 6, await titles()); await p.key('z', 2); await p.js('page.app.stage.scrollTop=0'); await sleep(250);
  await p.click('.alf-card:nth-child(3) .alf-edit'); await sleep(250); const o = () => doc('Forms.listed(L[2][1].options).map(([,x])=>x.text||"")'), type = async (l) => { for (const [i, t] of l.entries()) { if (i) await p.key('Enter'); await p.type(t); } };
  await p.click('.alf-card.on .alf-one input'); await type(['One', 'Two', 'Three']); await sleep(50);
  const g = await p.pos('.alf-card.on .alf-one .alf-grip'), t = await p.pos('.alf-card.on .alf-one:nth-child(3)'); await p.drag(g, [g[0], t[1] + 8]); w.same('a dragged option', (await o()).slice(0, 3), ['Two', 'Three', 'One']);
  const plain = await p.js(`(()=>{const t=document.querySelector('.alf-card.on .alf-one:last-child input');t.focus();const c=new DataTransfer();c.setData('text/plain','Four\\nFive\\n\\nSix');t.dispatchEvent(new ClipboardEvent('paste',{clipboardData:c,bubbles:true,cancelable:true}));return Forms.listed(Forms.listed(page.app.doc.items)[2][1].options).map(([,x])=>x.text)})()`); w.same('several lines become several options', plain.slice(-3), ['Four', 'Five', 'Six']);

  // Kinds, limits, required, copying.
  await p.click('.alf-card.on .alf-kind'); await menu('Several choices'); w.check('another kind keeps the options', (await doc('L[2][1].kind')) === 'choices' && (await o()).includes('Three')); await p.click('.alf-card.on [data-k$=":need"]'); w.check('needs an answer', (await doc('L[2][1].need')) === 1);
  await p.click('.alf-card.on [data-k$=":limits"]'); await p.type('2'); w.same('at least two', await doc('L[2][1].check'), { how: 'count', min: 2 }); w.check('the cursor stays', (await at()).endsWith(':min'), await at());
  await p.js('document.querySelector(".alf-card.on [aria-label^=Copy]").click()'); w.same('a copy', await doc('[L.length, L[3][1].kind, L[3][1].check.min, L[3][1].need, L[2][0]!==L[3][0]]'), [13, 'choices', 2, 1, true]);

  // Going to a part depending on the answer.
  await p.js('page.show(Forms.write(Forms.TEMPLATES[1].make()),"Event")'); await sleep(150); const n0 = await doc('L.length');
  await p.click('.alf-adder button:nth-child(3)'); await p.type('The end'); await p.key('Escape'); const c = await doc('L.findIndex(([,o])=>o.kind==="choice")+1');
  await p.click(`.alf-card:nth-child(${c}) .alf-edit`); await sleep(200);
  if (!(await p.js('!!document.querySelector(".alf-card.on .alf-go")'))) { await p.click('.alf-card.on [data-k$=":more"]'); await menu('Go to a part depending on the answer'); }
  const end = await doc('L.at(-1)[0]'); await p.js(`(()=>{const s=[...document.querySelectorAll('.alf-card.on .alf-go')].at(-1);s.value=${JSON.stringify(end)};s.dispatchEvent(new Event('change'))})()`);
  w.same('the last option goes to the last part', await doc(`Forms.listed(L[${c - 1}][1].options).at(-1)[1].go`), end); await p.key('Escape'); await p.js('page.app.builder.open(null)'); w.check('it says so', await p.js('[...document.querySelectorAll("[data-go]")].some((e)=>e.textContent.includes("The end"))'));
  await p.js(`page.app.builder.open(${JSON.stringify(end)})`); await p.click('.alf-card.on [data-k$=":drop"]'); await p.js('page.app.builder.open(null)'); w.check('without the part nobody is sent there', await p.js('![...document.querySelectorAll("[data-go]")].some((e)=>e.textContent.includes("The end"))')); w.check('the part is out', (await doc('L.length')) === n0);

  // A picture is made smaller and loses what else is in the file.
  const pic = await p.js(`(async()=>{const c=document.createElement('canvas');c.width=3000;c.height=1500;c.getContext('2d').fillRect(0,0,900,900);const b=await new Promise((r)=>c.toBlob(r,'image/jpeg'));const id=Forms.listed(page.app.doc.items)[0][0];page.app.builder.open(id);await page.app.builder.putPicture(id,new File([b,'GPS 47.1'],'a.jpg',{type:'image/jpeg'}));const o=page.app.doc.items[id],[t,s]=page.app.doc.pictures[o.pic];const i=await createImageBitmap(await (async()=>new Blob([Uint8Array.from(atob(s),(c)=>c.charCodeAt(0))],{type:t}))());return [t,i.width,i.height,atob(s).includes('GPS')]})()`); w.same('a picture', pic, ['image/webp', 1600, 800, false]);
  w.check('something that is no picture', await p.js(`(async()=>{const d=page.app.doc,id=Forms.listed(d.items)[0][0];await page.app.builder.putPicture(id,new File(['no'],'a.png',{type:'image/png'}));return page.app.doc===d && document.querySelector('.toast').textContent.includes('can’t be read')})()`));

  // Scrolling only scrolls.
  await fresh(); await p.click('[data-k=add]'); await menu('Number'); await p.click('.alf-card.on [data-k$=":limits"]'); await p.type('5'); const pos = await p.pos('.alf-card.on [data-k$=":min"]'); await p.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: pos[0], y: pos[1], deltaX: 0, deltaY: 240 }); await sleep(100); w.same('the wheel changes no number', await doc('L[0][1].check.min'), 5);

  // On a phone, and in the dark.
  await p.js('page.show(Forms.write(Forms.sample()),"Garden day")'); await p.size(390, 844, true); await sleep(200); w.check('nothing is wider than a phone', await p.js('document.documentElement.scrollWidth<=390 && page.app.stage.scrollWidth<=390')); await p.js('page.app.builder.open(Forms.listed(page.app.doc.items)[1][0])'); await sleep(250); w.check('also with a question open', await p.js('page.app.stage.scrollWidth<=390')); await p.dark(true); await p.shot('phone-dark');
});
