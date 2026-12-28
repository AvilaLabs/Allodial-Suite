// The board: moving cards with the mouse, a finger and keys, picking several, places, finding, colours, labels and reminders.
import { live, sleep, CTRL, ALT, SHIFT } from './live.mjs';
await live('board', 7802, async (w) => {
  const t = await w.window({}), same = async (n, f, want) => { let v; for (let i = 0; i < 40; i++) { v = await f(); if (JSON.stringify(v) === JSON.stringify(want)) break; await sleep(30); } w.check(n, JSON.stringify(v) === JSON.stringify(want), v); }, order = async () => (await t.cards()).join(' ');
  const six = `['A','B','C','D','E','F'].map((x,i)=>({title:x+x,pin:i<2?1:undefined,body:[say('text of '+x+' '+'more words '.repeat(i*4))]}))`, C = (s) => t.card(s);
  await t.open(six); await same('pinned ones first', order, 'AA BB CC DD EE FF');
  // The mouse.
  const p = await t.pos(C('CC')), q = await t.pos(C('EE'));
  await t.mouse('mouseMoved', ...p); await t.mouse('mousePressed', ...p); for (let i = 1; i <= 12; i++) { await t.mouse('mouseMoved', p[0] + (q[0] - p[0]) * i / 12, p[1] + (q[1] - p[1]) * i / 12, { buttons: 1, button: 'left' }); await sleep(25); } await t.shot('dragging'); await t.mouse('mouseReleased', ...q);
  await same('a card is moved with the mouse', order, 'AA BB DD EE CC FF'); await sleep(300);
  w.check('and nothing is left of it', await t.js(`!document.querySelector('.lifting,.landing,.held')&&!document.documentElement.classList.contains('dragging')`)); w.check('the note didn’t open', await t.is('!w'));
  const r = await t.pos(C('AA')); await t.drag(await t.pos(C('FF')), r, 14); await same('dropped among the pinned ones it is pinned', async () => (await t.is(`a.board.notes.find(n=>n.title==='FF').pin`)), 1); await sleep(300); await t.key('z', CTRL); await same('undo', order, 'AA BB DD EE CC FF'); await sleep(250);
  // Escape while something is carried.
  const s = await t.pos(C('DD')); await t.mouse('mouseMoved', ...s); await t.mouse('mousePressed', ...s); await t.mouse('mouseMoved', s[0] + 260, s[1], { buttons: 1, button: 'left' }); await sleep(60); await t.key('Escape'); await t.mouse('mouseReleased', s[0] + 260, s[1]); await sleep(300); await same('Escape puts it back', order, 'AA BB DD EE CC FF'); w.check('without opening it', await t.is('!w'));
  // Keys.
  await t.js(`Notes.now().view.go('n3')`); await t.key('ArrowRight', ALT | SHIFT); await same('moved with keys', order, 'AA BB EE DD CC FF'); w.check('it keeps the focus', await t.js(`document.activeElement.dataset.id==='n3'`));
  await t.key('ArrowUp'); w.check('arrows go where the card is', await t.js(`document.activeElement.dataset.id`) === 'n1', await t.js(`document.activeElement.dataset.id`));
  await t.key(' '); await t.key('ArrowLeft', SHIFT); await same('several are picked', () => t.is('[...a.picked].sort().join()'), 'n0,n1'); await sleep(160); await t.shot('picked');
  await t.key('Delete'); await same('and go to the trash together', order, 'EE DD CC FF'); await t.shot('toast'); await t.click(t.button('Undo', '.nt-says')); await same('the message takes it back', order, 'AA BB EE DD CC FF'); await sleep(250);
  // The mouse picks too, and the wheel only scrolls.
  await t.click(`${C('CC')}.querySelector('.nt-pick')`); await t.click(C('FF')); await same('picking with the mouse', () => t.is('[...a.picked].sort().join()'), 'n2,n5');
  await t.click(t.button('Colour', '.nt-picks')); await t.shot('colours'); await t.click(t.button('Sea', '.nt-pop')); await same('a colour for both', () => t.is(`a.board.notes.filter(n=>n.color==='sea').length`), 2); await t.key('Escape'); await same('Escape picks nothing', () => t.is('a.picked.size'), 0);
  // Labels.
  await t.click(C('DD'), { button: 'right' }); await t.shot('menu'); await t.click(t.button('Labels', '.nt-pop')); await t.type('Garden'); await t.key('Enter'); await same('a new label', () => t.is(`a.board.notes.find(n=>n.title==='DD').labels.map(l=>a.board.labels.get(l)).join()`), 'Garden'); await t.shot('labels'); await t.key('Escape'); w.check('Escape closes only the menu', await t.is('!a.popped'));
  await t.click(t.button('Garden', '.nt-side')); await same('the place of a label', order, 'DD'); await t.type('new here'); await t.key('Escape'); await same('what is written there gets it', order, 'new here DD'); await sleep(250);
  await t.click(t.button('Edit labels', '.nt-side')); await sleep(200); await t.shot('editlabels'); await t.click(t.button('Delete Garden', '.nt-ask')); await same('deleting a label keeps the notes', () => t.is(`a.board.notes.length+' '+a.board.labels.has(a.board.notes[0].labels[0])`), '7 false'); await t.key('Escape'); await sleep(50);
  // Archive and trash.
  await t.js(`Notes.now().view.go('n4')`); await t.key('F10', SHIFT); await t.click(t.button('Archive', '.nt-pop')); await sleep(200); await t.click(t.button('Archive', '.nt-side')); await same('the archive', order, 'EE');
  await t.js(`Notes.now().away(['n4'],'gone')`); await t.click(t.button('Trash', '.nt-side')); await same('the trash', order, 'EE'); await sleep(150); await t.shot('trash'); await t.click(C('EE')); await sleep(260); w.check('a note in the trash can only be read', await t.js(`document.querySelector('.nt-edit').contentEditable==='false'`)); await t.click(t.button('Put back', '.nt-foot')); await sleep(250); await t.click(t.button('Archive', '.nt-side')); await same('put back where it was', order, 'EE');
  await t.js(`(()=>{const a=Notes.now();a.away(['n4'],'gone')})()`); const file = await t.js(`(()=>{const a=Notes.now(),F=Notes.format;return btoa(String.fromCharCode(...F.write({...a.board,notes:a.board.notes.map(n=>n.gone?{...n,gone:Date.now()-31*864e5}:n)})))})()`);
  await t.js(`Notes.page.show(Uint8Array.from(atob('${file}'),c=>c.charCodeAt(0)),'T')`); await sleep(200); await same('after 30 days it is gone', () => t.is('a.board.notes.some(n=>n.gone)'), false);
  // Finding.
  await t.open(`[{title:'Crème brûlée',body:[say('eggs',{is:'check'})]},{title:'Long',body:Array.from({length:40},(_,i)=>say(i===33?'the needle is here':'line '+i))},{title:'Away',away:1,body:[say('needle')]},{title:'Pic',color:'sky',labels:['l1'],remind:{at:'2031-01-01T09:00'},body:[say('see')]}]`);
  await t.key('/'); await t.type('creme'); await same('finding without accents', order, 'Crème brûlée'); w.check('what was found is marked', await t.js(`document.querySelector('.nt-card mark').textContent==='Crème'`));
  await t.key('a', CTRL); await t.type('needle'); await same('in long notes and in the archive', order, 'Long Away'); w.check('the card shows the place', await t.js(`${C('Long')}.querySelector('mark')?.textContent==='needle'`)); await sleep(100); await t.shot('finding');
  await t.key('a', CTRL); await t.type('home'); await same('by label', order, 'Pic'); await t.key('Escape'); await same('Escape ends it', order, 'Crème brûlée Long Pic');
  await t.key('f', CTRL); await t.click(t.button('Checklists', '.nt-few')); await same('only checklists', order, 'Crème brûlée'); await t.click(t.button('Checklists', '.nt-few')); await t.click(t.button('Sky', '.nt-few')); await same('only a colour', order, 'Pic'); await t.key('Escape');
  // Reminders.
  await t.js(`Notes.now().view.go('n0')`); await t.key('F10', SHIFT); await t.click(t.button('Remind me', '.nt-pop')); await sleep(140); await t.shot('remind'); w.check('it says when it can’t', await t.js(`document.querySelector('.nt-remind').textContent.includes('nothing can remind you')`));
  await t.js(`(()=>{const [d,x]=document.querySelectorAll('.nt-remind input');d.value='2031-05-05';x.value='10:30'})()`); await t.click(t.button('Set', '.nt-remind')); await same('a reminder', () => t.is(`a.board.notes[0].remind.at`), '2031-05-05T10:30');
  await t.click(t.button('Reminders', '.nt-side')); await same('in order', order, 'Pic Crème brûlée'); await t.click(t.button('Notes', '.nt-side'));
  await t.js(`(()=>{const at=new Date(2031,0,1,8,59,59,700).getTime()-performance.now();Notes.time=()=>at+performance.now();Notes.now().clock()})()`); await w.until('when it is due, Notes says so', () => t.js(`document.querySelector('.nt-due .name')?.textContent==='Pic'&&document.querySelector('.nt-says').textContent.includes('Due now. Pic')`), 4000); await sleep(250); await t.shot('due');
  await t.click(t.button('Done', '.nt-due')); await same('done', () => t.is(`a.board.notes[3].remind.done`), 1);
  // Without motion everything is where it belongs at once.
  await t.look(false, true); await t.js(`Notes.now().view.go('n0')`); await t.key('Enter'); w.check('without motion a note is open at once', await t.js(`document.querySelector('.nt-note').getAnimations().length===0`)); await t.key('Escape'); w.check('and closed at once', await t.js(`!document.querySelector('.nt-note,.nt-scrim')`)); await t.look(false);
  await sleep(700); w.check('cards stand in the page in the order they are read', await t.js(`(()=>{const l=[...document.querySelectorAll('.nt-board>.nt-card')].map(e=>+e.getAttribute('aria-posinset'));return l.every((n,i)=>!i||n>l[i-1])})()`));
  // List view, and a narrow window with a finger.
  await t.click(t.button('As a list', '.nt-bar')); await sleep(260); await t.shot('listview'); w.check('one column', await t.js(`new Set([...document.querySelectorAll('.nt-board .nt-card')].map(e=>e.getBoundingClientRect().left)).size===1`)); await t.click(t.button('In columns', '.nt-bar'));
  await t.size(390, 780, true); await t.c('Emulation.setTouchEmulationEnabled', { enabled: true }); await t.open(six); await sleep(200);
  const touch = (type, ...at) => t.c('Input.dispatchTouchEvent', { type, touchPoints: at.length ? [{ x: at[0], y: at[1] }] : [] });
  const f = await t.pos(C('CC')), g = await t.pos(C('DD')); await touch('touchStart', ...f); await sleep(450); for (let i = 1; i <= 8; i++) { await touch('touchMove', f[0] + (g[0] - f[0]) * i / 8, f[1] + (g[1] - f[1]) * i / 8); await sleep(25); } await t.shot('phone-drag'); await touch('touchEnd'); await same('a finger moves a card after a long press', order, 'AA BB DD CC EE FF'); await sleep(300);
  const k = await t.pos(C('EE')); await touch('touchStart', ...k); await sleep(450); await touch('touchEnd'); await same('a long press alone picks it', () => t.is('a.picked.size'), 1); await sleep(450); await t.shot('phone-picked'); await t.js('Notes.now().unpick()');
  const m = await t.pos(C('DD')); await touch('touchStart', ...m); await sleep(30); await touch('touchEnd'); await sleep(300); w.check('a tap opens it', await t.is('!!w')); await t.shot('phone-note'); await t.click(t.button('Close', '.nt-foot')); await sleep(300); await t.shot('phone'); w.check('and Close closes it', await t.is('!w'));
});
