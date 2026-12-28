// Saving: versions from another computer while you type, saving that fails, closing, reading only, and a board in Drive.
import { live, sleep, CTRL } from './live.mjs';
await live('sync', 7804, async (w) => {
  const t = await w.window({}), same = async (n, f, want) => { let v; for (let i = 0; i < 50; i++) { v = await f(); if (JSON.stringify(v) === JSON.stringify(want)) break; await sleep(30); } w.check(n, JSON.stringify(v) === JSON.stringify(want), v); };
  // Another computer, as a board of its own that starts from what was saved last.
  await t.js(`window.other=(f)=>{const F=Notes.format,a=Notes.now(),b=window.far=F.read(window.farBytes||a.last||F.write(a.board)),n=f(b,F,Notes.edit);window.farBytes=F.write({...n,seen:{...b.seen,zfar:(b.seen.zfar||0)+1}});return Notes.now().changed(window.farBytes)}`);
  const start = `[{title:'T',body:[say('Hello world'),say('one',{is:'check'}),say('two',{is:'check'})]},{title:'U',body:[say('u')]}]`, one = async () => (await t.notes()).find((n) => n.startsWith('T')) || '';
  await t.open(start); await t.click(t.card('Hello')); await sleep(250); await t.click(t.line('Hello world')); await t.key('End'); await t.type(' and');
  await t.js(`other((b,F,E)=>({...b,notes:b.notes.map(n=>n.title==='T'?{...n,body:n.body.map((l,i)=>i===0?F.row(l.id,l.a,[F.run('Hello brave world')]):i===1?F.row(l.id,F.shape({is:'check',done:1}),l.runs):l)}:n)}))`);
  await same('both edits are there', one, 'T|Hello brave world and|+ one|o two'); await t.type(' me'); await same('and the cursor stayed', one, 'T|Hello brave world and me|+ one|o two');
  for (let i = 0; i < 3; i++) await t.key('z', CTRL); await same('undo leaves what the other one wrote', async () => (await one()).includes('brave') && (await one()).includes('+ one') && !(await one()).includes('and'), true); for (let i = 0; i < 3; i++) await t.key('y', CTRL);
  // While an input method puts a word together, it waits.
  await t.c('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 }); await t.js(`other((b,F,E)=>E.add(b,F.note({id:'far1',title:'Far'})))`); w.check('it waits for the word', await t.is('!!a.waiting&&a.composing')); await t.c('Input.insertText', { text: '蚊' }); await same('and then comes in', async () => (await t.notes()).includes('Far') && (await one()).includes('蚊'), true);
  // Deleted there, while it is written in here.
  await t.type(' more'); await t.js(`other((b,F,E)=>E.drop(b,['n0']))`); await same('a note deleted there stays, as it was edited here', async () => (await one()).includes('more'), true); w.check('and is still open', await t.is('!!w')); await t.key('Escape'); await sleep(250);
  await t.click(t.card('Far')); await sleep(250); await t.js(`(()=>{Notes.now().save()})()`); await sleep(50); await t.js(`(()=>{window.farBytes=Notes.now().last;other((b,F,E)=>E.drop(b,['far1']))})()`); await same('one that wasn’t edited closes', () => t.is('!w&&!a.board.notes.some(n=>n.id==="far1")'), true); w.check('with a word about it', await t.js(`document.querySelector('.nt-says').textContent.includes('deleted on another computer')`));
  // Saving that fails, and closing.
  await t.js(`window.farBytes=null;window.fails=true;window.kept=null`); await t.open(start, `{save:async(b)=>{if(window.fails)throw new Error('The disk is full.');window.kept=b},pause:0}`); await t.type('important'); await t.key('Escape');
  await w.until('it says that saving failed', () => t.js(`document.querySelector('.nt-says').textContent.includes('couldn’t be saved')`)); w.check('closing fails too', await t.js(`(async()=>{try{await Notes.now().close();return false}catch(e){return /couldn’t be saved/.test(e.message)}})()`)); w.check('and it is still there', (await t.notes())[0] === '|important');
  await t.js('window.fails=false'); await w.until('it tries again by itself', () => t.js(`!!window.kept&&Notes.text(window.kept).includes('important')`), 6000);
  await t.type('last words'); await t.js(`Notes.now().close()`); w.check('closing keeps what was just typed', await t.js(`Notes.text(window.kept).includes('last words')`)); w.check('and leaves nothing behind', await t.js(`!document.querySelector('.nt')`));
  // An old version can only be read.
  await t.js(`window.kept=null;Notes.page.show(Notes.page.sample(),'x')`).catch(() => {}); await sleep(100); await t.open(start, '{readonly:true,save:async()=>{window.kept=1}}'); await t.type('x'); w.check('nothing opens by typing', await t.is('!w')); await t.click(t.card('Hello')); await sleep(250); await t.type('x'); await t.click('.nt-gutter .nt-box'); await t.key('Escape'); await same('nothing changes', t.notes, ['T|Hello world|o one|o two', 'U|u']); w.check('and nothing is saved', await t.js('window.kept===null'));
});
