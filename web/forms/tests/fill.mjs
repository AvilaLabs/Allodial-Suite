// Filling it in: the preview, and one person after another on this computer. node web/forms/tests/fill.mjs
import { live, sleep } from './live.mjs';

await live('fill', 7752, async (w) => {
  const p = await w.window(); await p.js('page.shown'); await p.dark(false);
  const click = p.click; p.click = async (q, ...a) => { await sleep(230); if (typeof q === 'string') await p.js(`${q.startsWith('(') ? q : `document.querySelector(${JSON.stringify(q)})`}?.scrollIntoView({block:'nearest'})`); await click(q, ...a); };
  const B = (t, at = 'dialog[open]:last-of-type') => `([...document.querySelectorAll('${at} button')].find((b)=>b.textContent===${JSON.stringify(t)}))`, has = (s) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.innerText.includes(${JSON.stringify(s)})`), n = () => p.js('Object.keys(page.app.doc.answers).length');
  const show = (items, form = {}) => p.js(`page.show(Forms.write(Forms.build(${JSON.stringify({ title: 'Try', ...form })}, ${JSON.stringify(items.map(({ kind, title, ...more }) => [kind, title, more]))})),"Try")`);
  const focus = () => p.js('(()=>{const a=document.activeElement;return a.closest(".alf-q")?.querySelector(".alf-ask")?.innerText || a.tagName+" "+a.innerText})()');

  // The preview, with the keyboard.
  await p.click('[data-k=see]'); w.check('the preview opens', await has('Nothing you write here is kept')); await p.shot('preview');
  await p.click('.alf-foot .solid'); w.check('what is missing is said', await has('2 answers need another look.')); w.check('and the cursor is there', (await focus()).startsWith('Your name'), await focus()); w.check('it is marked for those who listen', await p.js('document.activeElement.getAttribute("aria-invalid")==="true" && !!document.activeElement.getAttribute("aria-describedby")')); await p.shot('missing');
  await p.type('Ana'); await p.key('Tab'); await p.key('ArrowDown'); w.check('arrows choose', await p.js('document.activeElement.checked')); await p.key('ArrowUp'); await p.key(' ');
  await p.click('.alf-foot .solid'); w.check('the second part', await has('Part 2 of 3')); w.check('its title has the focus', (await focus()).includes('The day'), await focus());
  await p.click('dialog .alf-option:nth-of-type(2) input'); await p.click(B('Back')); w.same('going back loses nothing', await p.js('[document.querySelector("dialog .alf-part input").value, !!document.querySelector("dialog input:checked")]'), ['Ana', true]); await p.click('.alf-foot .solid'); w.check('nor going forth', await p.js('!!document.querySelector("dialog input[type=checkbox]:checked")'));
  await p.click(B('Back')); await p.click('dialog .alf-option:last-of-type input'); w.check('another way through', await has('Part 1 of 2'), await p.js('document.querySelector("dialog .alf-steps").innerText')); await p.click('.alf-foot .solid'); w.check('it skips a part', await has('Before you go')); await p.click('.alf-foot .solid'); w.check('the end', await has('Thank you') && await has('Nothing') && await has('This was the preview')); const before = await n(); w.same('nothing was kept', before, 8);
  await p.click(B('Phone')); await p.shot('preview-phone'); await p.key('Escape'); w.check('Escape closes it and the focus is back', await p.js('!document.querySelector("dialog[open]") && document.activeElement.dataset.k==="see"'));

  // What is said about answers that don't fit.
  await show([{ kind: 'email', title: 'Mail' }, { kind: 'number', title: 'How many', whole: 1, check: { how: 'range', min: 1, max: 9 } }, { kind: 'choices', title: 'Which', options: ['A', 'B', 'C'], other: 1, check: { how: 'count', min: 2 } }, { kind: 'short', title: 'Code', check: { how: 'shape', text: 'AB-12', say: 'It is on the card.' } }, { kind: 'date', title: 'Day' }, { kind: 'rating', title: 'Stars' }, { kind: 'grid', title: 'Grid', rows: ['x', 'y'], cols: ['1', '2'], need: 1 }]); await sleep(200);
  await p.click('[data-k=see]'); const wrong = () => p.js('[...document.querySelectorAll("dialog .alf-bad .alf-wrong")].map((e)=>e.textContent)');
  await p.click('dialog input[type=email], dialog .alf-q:nth-of-type(1) input'); await p.type('ana@'); await p.key('Tab'); await p.type('12.5'); await p.key('Tab'); w.check('said as soon as you go on', (await wrong()).length === 2, await wrong());
  await p.click('dialog input[type=checkbox]'); await p.click('dialog .alf-q:nth-of-type(4) input'); await p.type('nope'); await p.click('.alf-foot .solid'); const l = await wrong(); w.say(JSON.stringify(l)); w.check('five things to look at', l.length === 5 && l.includes('It is on the card.'), l); await p.shot('wrong');
  await p.js('document.querySelector("dialog input").focus()'); await p.js('document.activeElement.select()'); await p.type('ana@example.org'); w.check('it goes away while you put it right', (await wrong()).length === 4); await p.key('Escape');

  // The wheel doesn't change a number, a date or a choice.
  await p.click('[data-k=see]'); await p.click('dialog .alf-q:nth-of-type(2) input'); await p.type('5'); const at = await p.pos('dialog .alf-q:nth-of-type(2) input'); await p.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: 200 }); await sleep(80); w.same('the wheel only scrolls', await p.js('document.querySelector("dialog .alf-q:nth-of-type(2) input").value'), '5'); await p.key('Escape');

  // One person after another.
  await show([{ kind: 'short', title: 'Name', need: 1 }, { kind: 'choice', title: 'Lunch', options: ['Yes', 'No'] }]); await sleep(200); await p.js('page.app.options.idle=1200');
  await p.click('[data-k=collect]'); await p.click('.alf-menu button'); w.check('it says that it is no lock', await has('It isn’t a lock')); await p.click(B('Begin')); await sleep(400); w.check('it takes the whole window', await p.js('(()=>{const r=document.querySelector(".alf-kiosk").getBoundingClientRect();return r.width===innerWidth&&r.height===innerHeight})()')); await p.shot('kiosk');
  for (const who of ['Ana', 'Ben']) { await p.click('.alf-kiosk input'); await p.type(who); await p.click('.alf-kiosk .alf-foot .solid'); await w.until(`${who} is done`, () => has('Thank you')); w.check('nothing of others is to be seen', !(await has(who)) && !(await p.js(`document.querySelector('.alf-kiosk').innerHTML.includes('8 answers')`))); await p.click(B('Next person')); w.same('the next one starts with an empty form', await p.js('document.querySelector(".alf-kiosk input").value'), ''); }
  w.same('both are in the form', [await n(), await p.js('Forms.sums.inTime(page.app.doc).map(([,a])=>Object.values(a.in)[0])')], [2, ['Ana', 'Ben']]); w.check('and in the file', await p.js('Object.keys(Forms.read(page.now.file.bytes).answers).length===2'));
  await p.key('Escape'); await p.key('Escape'); await sleep(100); w.check('Escape doesn’t leave it', await p.js('!!document.querySelector(".alf-kiosk[open]")'));
  await p.key('z', 2); w.same('Ctrl+Z doesn’t take an answer away', await n(), 2);
  await p.click('.alf-kiosk input'); await p.type('half'); await w.until('somebody who goes away is asked', () => has('Are you still there?'), 4000); await w.until('and then it is cleared', async () => !(await has('Are you still')) && await p.js('document.querySelector(".alf-kiosk input").value===""'), 5000);
  await p.click(B('Leave', '.alf-kiosk')); w.check('leaving asks', await has('Only whoever this form belongs to')); await p.click(B('Stop')); await sleep(100); w.check('and ends at the questions', await p.js('!document.querySelector("dialog") && page.app.tab==="ask" && !document.fullscreenElement'));
  await p.key('z', 2); w.same('undo leaves the answers of others alone', await n(), 2);
  await p.js('page.app.apply(Forms.edit.setForm(page.app.doc,{closed:1}))'); await p.click('[data-k=collect]'); await p.click('.alf-menu button'); w.check('a form that takes no answers', await has('You have stopped taking answers')); await p.key('Escape');

  // Points at the end.
  await show([{ kind: 'choice', title: 'Capital of France', options: ['Lyon', 'Paris'], points: 2, right: ['Paris'], why: 'Since long ago.' }], { quiz: 1, show: 1 }); await sleep(200); await p.click('[data-k=see]'); await p.click('dialog .alf-option input'); await p.click('.alf-foot .solid'); w.check('points and why', await has('0 of 2') && await has('Since long ago.') && await has('Paris'), await p.js('document.querySelector("dialog").innerText')); await p.shot('points');
});
