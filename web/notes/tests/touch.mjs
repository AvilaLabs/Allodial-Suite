// A phone: an open note fills the window, a card goes aside to the archive, a menu beside a finger only closes, and back goes back one thing at a time.
import { live, sleep } from './live.mjs';

await live('touch', 7478, async (w) => {
  const t = await w.window({ width: 412, height: 915, phone: true, load: false }), C = t.card, B = t.button, same = (n, got, want) => w.check(n, JSON.stringify(got) === JSON.stringify(want), { got, want });
  await t.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }); await t.load();
  await t.open(`[{title:'List',body:[say('one',{is:'check'}),say('two',{is:'check'}),say('three',{is:'check'})]},{title:'Text',body:[say('A few words')]},{title:'Third',body:[say('x')]},{title:'Fourth',body:[say('y')]}]`); await sleep(300);
  const touch = (type, pts) => t.c('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
  const tap = async (q, hold = 30) => { const at = Array.isArray(q) ? q : await t.pos(q); if (!at) throw new Error('not there: ' + q); await touch('touchStart', [at]); await sleep(hold); await touch('touchEnd', []); await sleep(320); };
  const pull = async (a, x, y = 0, { hold = 0, end = true } = {}) => { await touch('touchStart', [a]); if (hold) await sleep(hold); for (let i = 1; i <= 10; i++) { await touch('touchMove', [[a[0] + x * i / 10, a[1] + y * i / 10]]); await sleep(14); } if (end) { await touch('touchEnd', []); await sleep(380); } };
  const back = () => t.js('Notes.now().goBack()'), small = (root) => t.js(`[...document.querySelectorAll('${root} :is(button,input,select)')].filter((e)=>{const r=e.getBoundingClientRect();return r.width&&getComputedStyle(e).visibility==='visible'&&!e.matches('.nt-box,.nt-pick,.nt-chip,[type=search]')&&(r.height<40||r.width<40)}).map((e)=>(e.getAttribute('aria-label')||e.textContent)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height))`);

  same('what stands on the board is large enough', await small('.nt-main'), []);
  same('no word about keys', await t.js(`[...document.querySelectorAll('.nt [title]')].map((e)=>e.title).filter((x)=>/ {2}|Ctrl/.test(x))`), []);
  await tap(C('List')); w.check('a tap opens the note over the whole board', await t.js(`(()=>{const n=document.querySelector('.nt-note').getBoundingClientRect(),r=document.querySelector('.nt').getBoundingClientRect();return n.left===r.left&&n.width===r.width&&n.height===r.height})()`)); await t.shot('touch-note');
  w.check('and leaves the keyboard away', await t.js(`!document.activeElement.matches('input,textarea,[contenteditable=true]')`)); same('its buttons are large enough', await small('.nt-note'), []);
  await tap(`(document.querySelector('.nt-mark .nt-box'))`); same('a tick', await t.is('w.note.body.filter((l)=>l.a.done).length'), 1); await tap(B('Undo', '.nt-head')); same('taken back at the top', await t.is('w.note.body.filter((l)=>l.a.done).length'), 0);
  const g = await t.pos(`(document.querySelectorAll('.nt-mark .nt-grip')[2])`); await pull(g, 0, -100); same('an item goes up by its handle', (await t.notes()).find((x) => x.startsWith('List')), 'List|o three|o one|o two');
  await tap(B('Color', '.nt-foot')); w.check('the colors open', await t.js(`!!document.querySelector('.nt-colours')`)); await tap([200, 230]); same('a finger beside only closes them', await t.js(`[!!document.querySelector('.nt-pop'),!!Notes.now().writer]`), [false, true]);
  await tap(B('Labels', '.nt-foot')); w.check('labels, without the keyboard', await t.js(`!!document.querySelector('.nt-labels')&&!document.activeElement.matches('input')`)); same('back closes them', [await back(), await t.is('!!w')], [true, true]);
  same('and then the note', [await back(), await t.is('!!w')], [true, false]); await sleep(300);

  await tap('.nt-new'); await t.size(412, 480, true); await sleep(200); await t.type('Hello'); w.check('writing beside the keyboard', await t.js(`(()=>{const f=document.querySelector('.nt-foot').getBoundingClientRect(),l=document.querySelector('.nt-edit .ln').getBoundingClientRect();return f.bottom<=480.5&&l.bottom<f.top})()`)); await t.shot('touch-write');
  same('no small letters where one writes', await t.js(`[...document.querySelectorAll('.nt :is(input,textarea,select,[contenteditable=true])')].filter((e)=>parseFloat(getComputedStyle(e).fontSize)<16).length`), 0);
  await t.size(412, 915, true); await tap(B('Close', '.nt-note')); same('it is kept', (await t.notes()).some((x) => x === '|Hello'), true);

  const n = async () => (await t.cards()).length, was = await n(), a = await t.pos(C('Text'));
  await pull(a, 30); same('pulled a little, a card stays', await n(), was); same('and doesn’t open', await t.is('!!w'), false);
  await pull(a, 130, 6, { end: false }); await t.shot('touch-aside'); await touch('touchEnd', []); await sleep(400); same('pulled further it is in the archive', [await n(), await t.is(`!!a.board.notes.find((x)=>x.title==='Text').away`)], [was - 1, true]);
  await tap(B('Undo', '.nt-says')); same('and Undo brings it back', await n(), was);
  await tap(C('Third'), 480); same('holding picks', await t.is('a.picked.size'), 1); same('the bar for that is large enough', await small('.nt-picks'), []); await tap(C('Fourth')); same('and then a tap picks more', await t.is('a.picked.size'), 2);
  await tap(B('More', '.nt-picks')); await tap(B('Move to the trash', '.nt-pop')); same('to the trash', await n(), was - 2);
  await tap(B('Places', '.nt-bar')); w.check('the places', await t.js(`document.querySelector('.nt').classList.contains('places')`)); await tap(B('Trash', '.nt-side')); same('two are there', await n(), 2); same('back goes to the notes', [await back(), await t.is('a.look.view')], [true, 'notes']);
  await tap('.nt-find input'); await t.type('hello'); await sleep(100); same('finding', await n(), 1); same('back ends it, and then there is nothing left', [await back(), await n(), await back()], [true, was - 2, false]);

  await tap(B('New drawing', '.nt-write')); await pull([100, 400], 150, 120); same('a finger draws', await t.is('w.note.media[0].strokes.length'), 1); same('the pens are large enough', await small('.nt-pens'), []); await t.shot('touch-draw'); await back(); await back(); await sleep(300);
  for (const [x, y] of [[360, 640], [412, 915], [915, 412]]) {
    await t.size(x, y, true); await sleep(300); const out = () => t.js(`[...document.querySelectorAll('.nt *')].filter((e)=>{const r=e.getBoundingClientRect();return r.width&&getComputedStyle(e).visibility==='visible'&&!e.closest('.nt-side,.nt-few,.nt-format,.nt-probe')&&(r.right>innerWidth+1||r.left<-1)}).map((e)=>e.className)`);
    same(`${x} by ${y}: the board fits`, await out(), []); await t.js(`void Notes.now().openNote('n0')`); await sleep(300); same(`${x} by ${y}: a note fits and fills the window`, [await out(), await t.js(`document.querySelector('.nt-note').offsetWidth===innerWidth`)], [[], true]); await back(); await sleep(300);
  }
});
