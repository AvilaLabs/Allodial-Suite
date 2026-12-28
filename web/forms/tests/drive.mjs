// Forms inside of Drive, with made-up files. node web/forms/tests/drive.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { live, sleep } from './live.mjs';

const FILES = ['base', 'fill', 'sent', 'file', 'merge', 'edit', 'sums', 'out', 'samples', 'ui', 'builder', 'results', 'forms'];
// As long as Drive doesn't know Forms yet, the test adds it to the page on its way to the browser.
const patch = {
  // Made-up files, as when the page is opened without its server.
  'real.js': (s) => s.replace(/^const real = .*$/m, 'const real = null;'),
  'index.html': (s) => (s.includes('forms/forms.js') ? s : s.replace('<script src="programs.js">', `${FILES.map((f) => `<script src="forms/${f}.js"></script>`).join('\n')}\n<script src="programs.js">`).replace('</head>', '<link rel="stylesheet" href="forms/forms.css">\n</head>')),
  'programs.js': (s) => (s.includes('of: Forms') ? s : s.replace("office: 'xlsx' },\n", "office: 'xlsx' },\n  form: { of: Forms, name: 'Forms', blank: 'Untitled', new: 'New form', from: [], office: 'csv' },\n")),
};
await live('drive', 7756, async (w) => {
  const p = await w.window('index.html'); await p.dark(false); await sleep(300);
  const drop = async (list) => { const at = await p.pos('.alf-stage'), data = { items: [], files: list, dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver', 'drop']) await p.c('Input.dispatchDragEvent', { type, x: at[0], y: at[1], data }); await sleep(300); };
  const A = 'document.querySelector("dialog.viewer .alf")', files = () => p.js('S.files.size'), top = () => p.js('[...document.querySelectorAll("dialog[open]")].at(-1).className');
  await p.js('newFile("form")'); await w.until('a new form opens', () => p.js(`!!${A}`)); await sleep(300);
  await p.type('Lunch'); await p.key('Enter'); await sleep(50); await p.shot('drive-new');
  await p.click('[data-k=add]'); await sleep(150); w.check('the menu lies over the window', await p.js('(()=>{const b=document.querySelector(".alf-menu button"),r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.left+20,r.top+10))})()')); await p.click('.alf-menu button:nth-of-type(3)'); await p.type('Soup or salad?'); await p.key('Enter'); await p.type('Soup'); await p.key('Enter'); await p.type('Salad');
  await w.until('it is saved and has its name', () => p.js('[...S.files.values()].some((f)=>cur(f).name==="Lunch.alform" && cur(f).body.bytes && Object.keys(Forms.read(cur(f).body.bytes).items).length===1)'));
  await p.key('Escape'); await sleep(100); w.check('Escape closes the question and not the window', (await top()).includes('viewer') && await p.js('!document.querySelector(".alf-card.on")')); await p.key('z', 2); w.check('Ctrl+Z is for the form', await p.js(`${A}.innerText.includes('Soup or salad')`)); await p.key('y', 2);
  const before = await files(), id = await p.js('Forms.read(cur([...S.files.values()].find((f)=>cur(f).name==="Lunch.alform")).body.bytes).id');
  const one = `${w.dir}/a.alanswer`; writeFileSync(one, JSON.stringify({ allodial: 'form answers', version: 1, form: id, id: 'answeranswer0001', title: 'Lunch', at: Date.now(), in: {}, asked: {} })); await drop([one]);
  w.same('a file with answers goes into the form and not into Drive', [await files(), await p.js(`${A}.innerText.includes('1 answer')`)], [before, true]); await p.shot('drive-answers');
  await p.click('[data-k=see]'); await sleep(200); w.check('the preview lies over it', (await top()).includes('alf-preview')); await p.key('Escape'); await sleep(100); w.check('and Escape only closes that', (await top()).includes('viewer'));
  w.check('Sheets is here, so the table can be one of its own', await p.js('(async()=>{const b=await Forms.exports.alsheet(Forms.write(Forms.sample()),"x");const u=new Uint8Array(await new Response(b).arrayBuffer());return Sheets.text(u).includes("Mara")})()'));
  await p.click('[data-k=give]'); await sleep(150); await p.click('.alf-menu button'); await w.until('it comes as a file', () => readdirSync(w.dir).some((f) => f.endsWith('.alsheet'))); w.check('that isn’t empty', readFileSync(`${w.dir}/${readdirSync(w.dir).find((f) => f.endsWith('.alsheet'))}`).length > 100);
  w.check('a small picture', await p.js('(()=>{const f=[...S.files.values()].find((f)=>cur(f).name==="Lunch.alform");return thumb(f,cur(f)).innerText||thumb(f,cur(f)).textContent})()'));
  await p.size(390, 844, true); await sleep(200); w.check('on a phone nothing is too wide', await p.js(`${A}.querySelector('.alf-stage').scrollWidth<=390`)); await p.shot('drive-phone');
  await p.js('document.querySelector("dialog.viewer").leave ? document.querySelector("dialog.viewer").leave(true) : document.querySelector("dialog.viewer").close()'); await w.until('it closes', () => p.js('!document.querySelector("dialog.viewer")'));
}, { patch });
