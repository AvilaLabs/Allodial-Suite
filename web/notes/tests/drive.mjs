// Notes inside of Drive, with its made-up files: a new board, Escape, saving, the small picture, history, a copy into Docs.
import { live, sleep, SHIFT } from './live.mjs';
// Until Drive knows Notes by itself, this page is told about it here.
const FILES = ['format', 'merge', 'edit', 'find', 'convert', 'draw', 'board', 'writer', 'pen', 'ui'];
const change = (path, bytes) => {
  let s = bytes.toString();
  if (/^\/(index\.html)?$/.test(path) && !s.includes('notes/format.js')) s = s.replace('</head>', '<link rel="stylesheet" href="notes/notes.css">\n</head>').replace('<script src="programs.js">', `${FILES.map((f) => `<script src="notes/${f}.js"></script>`).join('\n')}\n<script src="programs.js">`);
  else if (path === '/programs.js' && !s.includes('of: Notes')) s = s.replace('const PROGRAMS = {', "const PROGRAMS = {\n  note: { of: Notes, name: 'Notes', blank: 'Notes', new: 'New board of notes', from: [], office: 'zip' },");
  else if (path === '/real.js') s = s.replace("/^(http|allodial:)/.test(location.protocol)", 'false'); // no host here, so it shows made-up files
  else return bytes;
  return Buffer.from(s);
};
await live('drive', 7805, async (w) => {
  const t = await w.window({ path: '/' }), here = (s) => t.js(`document.querySelector('dialog.viewer')?.textContent.includes(${JSON.stringify(s)})`), text = (s, q = 'button') => `([...document.querySelectorAll('${q}')].find(e=>e.offsetParent&&e.textContent.trim()===${JSON.stringify(s)}))`;
  await sleep(400);
  if (await t.js(`!!document.querySelector('dialog.start')`)) { await t.js(`document.querySelector('dialog.start').remove()`); }
  await t.js(`newFile('note')`); await w.until('a new board opens', () => t.js(`!!document.querySelector('dialog.viewer .nt-write')`)); await sleep(400);
  await t.type('Written in Drive'); await sleep(250); await t.shot('drive-note'); await t.key('f', 2); await t.type('drive'); await sleep(60); w.check('Ctrl+F finds in the note', await t.js(`document.querySelector('.nt-seek>span:not(.icon)')?.textContent==='1 of 1'`)); await t.key('Escape'); w.check('and Escape leaves the note open', await t.js(`!!document.querySelector('.nt-note')&&!document.querySelector('.nt-seek')`)); await t.key('Escape'); await sleep(250); w.check('Escape closes the note', await t.js(`!document.querySelector('.nt-note')&&!!document.querySelector('.nt-card')`)); w.check('and not the board', await here('Written in Drive'));
  await t.key(' '); await sleep(50); await t.key('Escape'); w.check('Escape also ends picking', await t.js(`document.querySelector('.nt-picks').hidden&&!!document.querySelector('dialog.viewer')`)); await t.key('Escape'); await t.key('Escape'); w.check('it doesn’t close the board', await t.js(`!!document.querySelector('dialog.viewer .nt')`));
  await w.until('it is saved', () => t.js(`[...S.files.values()].some(f=>f.type==='note'&&f.v.length>1&&Notes.text(cur(f).body.bytes).includes('Written in Drive'))`));
  await t.js(`document.querySelector('.nt-card').focus()`); await t.key('F10', SHIFT); w.check('Docs is there, so a note can go into a document', await t.js(`!!${text('Copy into a new document')}`)); await t.click(text('Copy into a new document')); await w.until('and it does', () => t.js(`[...S.files.values()].some(f=>cur(f).name==='Written in Drive.aldoc'&&Docs.text(cur(f).body.bytes).includes('Written in Drive'))`)); await t.shot('drive-board');
  await t.type('Last thing'); await t.click('.viewbar [aria-label=Close]'); await w.until('the board closes', () => t.js(`!document.querySelector('dialog.viewer')`)); w.check('with what was open in it', await t.js(`[...S.files.values()].some(f=>f.type==='note'&&Notes.text(cur(f).body.bytes).includes('Last thing'))`)); await sleep(300); await t.shot('drive-files');
  // More notes than one board can have, dropped on it. The boards beside it are real files of Drive.
  await t.js(`newFile('note')`); await w.until('another board', () => t.js(`!!document.querySelector('dialog.viewer .nt-write')`)); await sleep(400);
  await t.js(`(()=>{const d=new DataTransfer(),line='x'.repeat(999)+'\\n';for(let i=0;i<10;i++)d.items.add(new File([JSON.stringify({title:'Large '+i,textContent:line.repeat(1900),isTrashed:false,isArchived:false,createdTimestampUsec:1.6e15+i*1e9,userEditedTimestampUsec:1.7e15})],'l'+i+'.json',{type:'application/json'}));for(const k of ['dragover','drop'])document.querySelector('dialog.viewer .nt').dispatchEvent(new DragEvent(k,{dataTransfer:d,bubbles:true,cancelable:true}))})()`);
  await w.until('it asks what to do with them', () => t.js(`(document.querySelector('.nt-ask')?.textContent||'').includes('More than one board')`), 20000); await sleep(250); await t.shot('drive-boards'); await t.key('Enter');
  const large = () => t.js(`[...S.files.values()].filter(f=>f.type==='note').map(f=>[cur(f).name,(Notes.text(cur(f).body.bytes).match(/Large /g)||[]).length]).filter(x=>x[1])`);
  await w.until('they are on this board and on one beside it', async () => { const l = await large(); return l.length === 2 && l[0][1] + l[1][1] === 10; }, 20000); w.say(JSON.stringify(await large())); await t.shot('drive-boards-done');
}, change);
