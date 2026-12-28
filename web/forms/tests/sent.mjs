// The page that is sent: opened as a file, filled in, and what it gives back dropped into the form. node web/forms/tests/sent.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { live, sleep } from './live.mjs';

await live('sent', 7754, async (w) => {
  const p = await w.window(); await p.js('page.shown'); await p.dark(false);
  const files = (end) => readdirSync(w.dir).filter((f) => f.endsWith(end)), B = (t, at = 'dialog[open]') => `([...document.querySelectorAll('${at} button')].find((b)=>b.textContent===${JSON.stringify(t)}))`;
  const n = () => p.js('Object.keys(page.app.doc.answers).length'), said = () => p.js('[...document.querySelectorAll("dialog[open], .toast")].at(-1)?.innerText || ""');
  /** Lets files fall onto the form, as from a folder. */
  const drop = async (list) => { const at = await p.pos('.alf-stage'), data = { items: [], files: list, dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver', 'drop']) await p.c('Input.dispatchDragEvent', { type, x: at[0], y: at[1], data }); await sleep(300); };
  await p.js('window.outside=0;for(const t of ["dragenter","dragover","drop"])document.addEventListener(t,()=>outside++)');

  await p.click('[data-k=collect]'); await p.click('.alf-menu button:nth-child(2)'); w.check('it says that nothing is encrypted', (await said()).includes('aren’t encrypted')); await p.shot('send'); await p.click(B('Save the page'));
  await w.until('one file', () => files('.html').length === 1 && !files('.crdownload').length); const file = `${w.dir}/${files('.html')[0]}`, html = readFileSync(file, 'utf8'); w.say(`${files('.html')[0]}, ${Math.round(html.length / 1024)} kB`);
  w.check('no answers of others in it', !html.includes('Mara') && !html.includes('Look after the children'));

  // Somebody opens it, from their own folder.
  const q = await w.window('file://' + file); await q.dark(false); await sleep(200); w.check('the form is there', (await q.js('document.body.innerText')).includes('Can you come?')); await q.shot('sent-1');
  const calls = []; await q.c('Network.enable'); q.on('Network.requestWillBeSent', (e) => { if (!/^(blob|data|file):/.test(e.request.url)) calls.push(e.request.url); });
  w.same('it can’t connect to anything', await q.js(`(async()=>{const out=[];try{await fetch('http://127.0.0.1:7754/forms/base.js');out.push('fetch')}catch{};await new Promise((r)=>{const i=new Image();i.onload=()=>{out.push('img');r()};i.onerror=r;i.src='http://127.0.0.1:7754/x.png'});try{new WebSocket('ws://127.0.0.1:7754');}catch{};const s=document.createElement('script');s.textContent='window.bad=1';document.head.append(s);try{eval('window.bad=2')}catch{};if(window.bad)out.push('script');return out})()`), []);
  w.errors.splice(0); // the browser says what it has refused
  await q.click('#page input'); await q.type('Zoë, =1+1 "x"'); await q.js('document.querySelectorAll("#page input[type=radio]")[0].click()'); await q.click('.alf-foot .solid'); await sleep(250); await q.js('document.querySelectorAll("#page input[type=checkbox]")[1].click()'); await q.js('document.querySelector("#page input[inputmode]").focus()'); await q.type('3');
  for (let i = 0; i < 3 && !(await q.js('document.body.innerText.includes("Thank you")')); i++) { await q.js('document.querySelector(".alf-foot .solid").click()'); await sleep(300); }
  await w.until('a file with the answers', () => files('.alanswer').length === 1); const text = await q.js('document.body.innerText'); w.check('it says that they aren’t sent yet and not encrypted', text.includes('aren’t sent yet') && text.includes('isn’t encrypted') && text.includes('garden@example.org'), text); await q.shot('sent-2');
  const two = `${w.dir}/${files('.alanswer')[0]}`, one = `${w.dir}/first.txt`, raw = readFileSync(two, 'utf8'), got = JSON.parse(raw); writeFileSync(one, raw); // the browser of this test writes over a file of the same name w.say(`${files('.alanswer')[0]}, ${raw.length} bytes`); w.same('what is in the file', Object.keys(got).sort(), ['allodial', 'asked', 'at', 'form', 'id', 'in', 'title', 'version']);
  await q.click(B('Change my answers', '#page')); await sleep(250); w.check('changing it keeps what was written', (await q.js('document.querySelector("#page input").value')).startsWith('Zoë')); await q.js('document.querySelector("#page input").focus();document.querySelector("#page input").select()'); await q.type('Zoë K.');
  for (let i = 0; i < 4 && !(await q.js('document.body.innerText.includes("Thank you")')); i++) { await q.js('document.querySelector(".alf-foot .solid").click()'); await sleep(300); }
  await w.until('the file is saved again', () => readFileSync(two, 'utf8').includes('Zoë K.')); w.check('it is the same answer, only newer', JSON.parse(readFileSync(two, 'utf8')).id === got.id && JSON.parse(readFileSync(two, 'utf8')).at > got.at);
  await q.size(390, 844, true); await sleep(150); w.check('it fits a phone', await q.js('document.documentElement.scrollWidth<=390')); await q.js('Forms.page.reset()'); await q.dark(true); await sleep(150); await q.shot('sent-phone');

  // They come back.
  await drop([one]); w.same('dropped in once', [await n(), (await said()).includes('1 answer came in')], [9, true]); w.same('Drive wouldn’t get to see the file', await p.js('outside'), 0); w.check('it shows the answers', await p.js('page.app.tab==="got"'));
  w.check('the same words', await p.js('Object.values(page.app.doc.answers).some((a)=>Object.values(a.in).includes(\'Zoë, =1+1 "x"\'))'));
  await drop([one]); w.same('dropped in twice it counts once', [await n(), (await said()).includes('here already')], [9, true]); await drop([two]); w.same('a newer one takes its place', [await n(), await p.js('Object.values(page.app.doc.answers).some((a)=>Object.values(a.in).includes("Zoë K."))')], [9, true]); await drop([one]); w.check('and the old one doesn’t come back', await p.js('Object.values(page.app.doc.answers).some((a)=>Object.values(a.in).includes("Zoë K."))'));

  // Deleted, for another form, changed since, and nonsense.
  await p.js(`page.app.apply(Forms.edit.removeAnswers(page.app.doc,[${JSON.stringify(got.id)}]))`); await drop([two]); w.check('a deleted one asks first', (await n()) === 8 && (await said()).includes('Deleted here before'), await said()); await p.shot('deleted'); await p.click(B('Take it in after all')); await sleep(200); w.same('and comes back if you say so', await n(), 9);
  await p.js(`page.app.apply(Forms.edit.removeAnswers(page.app.doc,[${JSON.stringify(got.id)}]))`); await p.js('(()=>{const d=page.app.doc,[k]=Forms.listed(d.items)[0];page.app.apply(Forms.edit.removeItem(d,k))})()');
  const w2 = (f, o) => { writeFileSync(`${w.dir}/${f}`, typeof o === 'string' ? o : JSON.stringify(o)); return `${w.dir}/${f}`; }, number = Object.keys(got.in).find((k) => typeof got.in[k] === 'number');
  await p.js(`(()=>{const d=page.app.doc;page.app.apply(Forms.edit.changeKind(d,${JSON.stringify(number)},'date').doc)})()`);
  await drop([w2('changed.alanswer', { ...got, id: 'freshfreshfresh1' }), w2('other.alanswer', { ...got, form: 'otherotherother1' }), w2('nonsense.alanswer', '{"allodial":"form answers","version":1'), w2('evil.alanswer', { ...got, id: '__proto__', in: { __proto__: 1 } }), w2('photo.png', 'PNG'), w2('html.alanswer', { ...got, id: 'freshfreshfresh2', in: { [Object.keys(got.in)[0]]: '<img src=x onerror=alert(1)>' } })]);
  const all = await said(); w.say(all.replace(/\n+/g, ' / ').slice(0, 900)); w.check('it says what came in and what didn’t', ['2 answers came in', 'What doesn’t fit', 'For another form', 'Not read', 'nonsense.alanswer', 'photo.png', 'evil.alanswer'].every((s) => all.includes(s)), all); await p.shot('came'); await p.click(B('Close')); w.same('the good ones are in', await n(), 10);
  for (const v of ['sum', 'one', 'table']) { await p.js(`page.app.results.go('${v}')`); w.check(`no script from an answer, ${v}`, await p.js('!document.querySelector(".alf img[src=x]")')); }
  await p.js('page.app.apply(Forms.edit.setForm(page.app.doc,{closed:1}))'); await drop([w2('late.alanswer', { ...got, id: 'freshfreshfresh3' })]); w.check('a form that is closed asks', (await n()) === 10 && (await said()).includes('stopped taking answers')); await p.click(B('Take them in')); await sleep(150); w.same('and takes it if you want', await n(), 11);
  await p.js('document.querySelectorAll("dialog").forEach((d)=>d.close())');

  // As text, for those who can't send a file.
  await p.js('page.app.pasteAnswers()'); await p.js(`document.querySelector('dialog textarea').value=${JSON.stringify(JSON.stringify({ ...got, id: 'freshfreshfresh4' }))}`); await p.js('page.app.apply(Forms.edit.setForm(page.app.doc,{closed:null}))'); await p.click(B('Take them in')); await sleep(150); w.same('pasted', await n(), 12);
  w.same('nothing was asked for from anywhere', calls.filter((u) => !u.includes(':7754/')), []); w.check('the page is still there', existsSync(file));
});
