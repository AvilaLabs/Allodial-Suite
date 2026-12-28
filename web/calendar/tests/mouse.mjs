// Making, moving and stretching with the mouse, in the week and in the month, and taking it back.
import { live, calendar, sleep } from './live.mjs';

await live('mouse', 7902, async (w) => {
  const p = await w.window(), t = calendar(p), A = t.A, M = (h, m = 0) => h * 60 + m;
  await p.js('page.shown'); await t.fresh(); await t.go('2027-02-10', 'week'); await t.scroll(M(8));
  // drawing a new one
  await p.drag(await t.at('2027-02-10', M(10, 2)), await t.at('2027-02-10', M(11, 25)));
  await sleep(150); w.check('a small window asks for the title', await p.js(`document.activeElement.getAttribute('aria-label')`) === 'Title'); w.same('nothing is kept yet', await t.events(), []);
  w.check('it is shown where it was drawn', await p.js(`document.querySelector('.alcal-trial small')?.textContent.startsWith('10:00 to 11:30')`), await p.js(`document.querySelector('.alcal-trial')?.textContent`));
  await p.type('Budget'); await p.key('Enter'); await sleep(250); w.same('kept', await t.events(), [['Budget', '2027-02-10T10:00', '11:30', null]]); w.check('said', (await t.toast()).startsWith('Added on'), await t.toast());
  // clicking a free place, and leaving it
  await p.click(await t.at('2027-02-11', M(14, 10))); await sleep(150); w.check('a click takes the usual length', (await p.js(`document.querySelector('.alcal-trial').textContent`)).includes('2:00 to 3:00 pm'), await p.js(`document.querySelector('.alcal-trial').textContent`)); await p.key('Escape'); await sleep(80);
  w.same('left', [(await t.events()).length, await p.js(`document.querySelectorAll('.alcal-trial').length`)], [1, 0]);
  await p.click(await t.at('2027-02-11', M(14, 10))); await sleep(120); await p.click(await t.at('2027-02-12', M(16, 10))); await sleep(120); w.check('a click beside only closes it', !(await p.js(`!!document.querySelector('.alcal-compose')`)));
  // moving and stretching
  const ev = async (title, f = 0.4) => { const r = await p.js(`(()=>{const r=${t.ev(title)}.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`); return [r[0] + r[2] / 2, r[1] + r[3] * f]; };
  let a = await ev('Budget'); const day = (await t.at('2027-02-11', 0))[0] - (await t.at('2027-02-10', 0))[0];
  await p.drag(a, [a[0] + day, a[1] + 48], { mid: async () => { await p.shot('mouse-move'); } }); await sleep(260); w.same('a day later and an hour', await t.events(), [['Budget', '2027-02-11T11:00', '12:30', null]]);
  a = await ev('Budget'); const bottom = await p.js(`(()=>{const r=${t.ev('Budget')}.getBoundingClientRect();return [r.left+r.width/2,r.bottom-2]})()`); await p.drag(bottom, [bottom[0], bottom[1] + 24]); await sleep(260); w.same('longer', await t.events(), [['Budget', '2027-02-11T11:00', '13:00', null]]);
  const top = await p.js(`(()=>{const r=${t.ev('Budget')}.getBoundingClientRect();return [r.left+r.width/2,r.top+1]})()`); await p.drag(top, [top[0], top[1] - 24]); await sleep(260); w.same('earlier', await t.events(), [['Budget', '2027-02-11T10:30', '13:00', null]]);
  // Escape while dragging
  a = await ev('Budget'); await p.mouse('mouseMoved', ...a, { button: 'none' }); await p.mouse('mousePressed', ...a); await p.mouse('mouseMoved', a[0] + 30, a[1] + 60, { buttons: 1 }); await p.mouse('mouseMoved', a[0] + 40, a[1] + 90, { buttons: 1 }); await p.key('Escape'); await p.mouse('mouseReleased', a[0] + 40, a[1] + 90); await sleep(100); w.same('Escape leaves it', await t.events(), [['Budget', '2027-02-11T10:30', '13:00', null]]); w.check('and no card opens', !(await p.js(`!!document.querySelector('.alcal-card')`)));
  // up to the whole days, and back down
  const strip = await p.js(`(()=>{const r=document.querySelector('.alcal-area').getBoundingClientRect();return [0,r.top+3]})()`); a = await ev('Budget'); await p.drag(a, [a[0], strip[1]]); await sleep(260); w.same('for the whole day', await t.events(), [['Budget', '2027-02-11', null, null]]);
  await p.drag(await ev('Budget', 0.5), await t.at('2027-02-12', M(9, 5))); await sleep(260); w.same('and at a time again', await t.events(), [['Budget', '2027-02-12T09:00', '10:00', null]]);
  for (let i = 0; i < 6; i++) { await p.key('z', 2); await sleep(60); } w.same('all of it taken back', await t.events(), []); for (let i = 0; i < 6; i++) { await p.key('z', 10); await sleep(60); } w.same('and done again', await t.events(), [['Budget', '2027-02-12T09:00', '10:00', null]]);
  // one of many
  await t.fresh(); await t.go('2027-02-10', 'week'); await t.put([{ title: 'Run', at: '2027-02-01T09:00', to: '10:00', repeat: 'FREQ=DAILY' }]); await t.scroll(M(7)); await sleep(60);
  a = await p.pos(t.ev('Run', 3)); await p.drag(a, [a[0], a[1] + 96]); await sleep(150); w.check('it asks which', await p.js(`document.querySelector('.alcal-menu')?.textContent.includes('Move which ones?')`)); await p.shot('mouse-which'); await t.menu('Only this one'); await sleep(250);
  w.same('only one', await p.js(`Object.entries([...${A}.book.events.values()][0].changed)`), [['2027-02-10', { at: '2027-02-10T11:00', to: '12:00', zone: await p.js(`${A}.zone`) }]]);
  a = await p.pos(t.ev('Run', 1)); await p.drag(a, [a[0], a[1] - 48]); await sleep(150); await p.key('Escape'); await sleep(150); w.check('leaving the question leaves it', (await p.js(`${A}.book.undos.length`)) === 1);
  a = await p.pos(t.ev('Run', 5)); await p.drag(a, [a[0], a[1] - 48]); await sleep(150); await t.menu('This and later'); await sleep(250); w.same('later ones', (await t.events()).map((x) => [x[1], x[3]]), [['2027-02-01T09:00', 'FREQ=DAILY;UNTIL=20270211'], ['2027-02-12T08:00', 'FREQ=DAILY']]);
  // the wheel scrolls and changes nothing
  const before = await t.events(), y = await p.js(`${A}.view.scroll.scrollTop`); await p.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 500, deltaX: 0, deltaY: 200 }); await sleep(250); w.same('the wheel', [await t.events(), await p.js(`${A}.view.from===Calendar.readDay('2027-02-07')||${A}.view.from===Calendar.readDay('2027-02-08')`), (await p.js(`${A}.view.scroll.scrollTop`)) > y], [before, true, true]);

  // the month
  await t.fresh(); await t.go('2027-02-10', 'month');
  await p.drag(await t.cell('2027-02-09'), await t.cell('2027-02-11')); await sleep(150); await p.type('Fair'); await p.key('Enter'); await sleep(250); w.same('three days', await t.events(), [['Fair', '2027-02-09', '2027-02-11', null]]);
  await t.put([{ title: 'Call', at: '2027-02-15T14:00', to: '15:00' }]); a = await p.pos(t.ev('Call')); await p.drag(a, await t.cell('2027-02-24')); await sleep(250); w.same('another day, the same time', (await t.events())[1], ['Call', '2027-02-24T14:00', '15:00', null]);
  const right = await p.js(`(()=>{const r=${t.ev('Fair')}.getBoundingClientRect();return [r.right-3,r.top+8]})()`); await p.drag(right, [(await t.cell('2027-02-12'))[0], right[1]]); await sleep(250); w.same('a day longer', (await t.events())[0], ['Fair', '2027-02-09', '2027-02-12', null]);
  await t.put(Array.from({ length: 9 }, (_, i) => ({ title: `n${i}`, at: `2027-02-17T${10 + i}:00` }))); await p.click('.alcal-more'); await sleep(150); w.check('more of a day', (await p.js(`document.querySelectorAll('.alcal-daylist .alcal-ev').length`)) === 9); await p.shot('mouse-more'); await p.key('Escape');
  await p.click('.alcal-num[data-go="' + await p.js(`Calendar.readDay('2027-02-17')`) + '"]'); await sleep(300); w.same('a day opens', await p.js(`[${A}.mode,Calendar.dayText(${A}.view.from),document.querySelectorAll('.alcal-stage .alcal-pane').length]`), ['day', '2027-02-17', 1]);
  // turning quickly
  await p.js(`${A}.setMode('month')`); for (let i = 0; i < 5; i++) await p.js(`${A}.turn(1)`); await sleep(400); w.same('five months on, and one pane', await p.js(`[document.querySelector('.alcal-title').textContent,document.querySelectorAll('.alcal-stage .alcal-pane').length]`), ['July 2027', 1]);
  // calendars on and off
  await p.click('.alcal-cal'); await t.go('2027-02-10'); await sleep(300); w.same('switched off', await t.seen(), []); await p.click('.alcal-cal'); await sleep(200); w.check('and on', (await t.seen()).length > 3);
});
