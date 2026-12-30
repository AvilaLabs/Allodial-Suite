// Looking at the answers, deleting them, and saving them as a table. node web/forms/tests/results.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { live, sleep } from './live.mjs';

await live('results', 7753, async (w) => {
  const p = await w.window(); await p.js('page.shown'); await p.dark(false);
  const click = p.click; p.click = async (q, ...a) => { await sleep(180); if (typeof q === 'string') await p.js(`${q.startsWith('(') ? q : `document.querySelector(${JSON.stringify(q)})`}?.scrollIntoView({block:'nearest'})`); await click(q, ...a); };
  const B = (t, at = '') => `([...document.querySelectorAll('${at} button')].find((b)=>b.textContent===${JSON.stringify(t)}))`, n = () => p.js('Object.keys(page.app.doc.answers).length'), text = (q = '.alf-results') => p.js(`document.querySelector(${JSON.stringify(q)}).innerText`), files = (end) => readdirSync(w.dir).filter((f) => f.endsWith(end));
  const by = (t) => `(()=>[...document.querySelectorAll('.alf-sums section')].find((s)=>s.querySelector('h3').textContent.startsWith(${JSON.stringify(t)})))()`;

  await p.click('[data-k="chip:got"]'); w.check('eight answers', (await text()).startsWith('8 answers'));
  // The widths and heights are measured on the screen, and compared with the counts from the answers themselves.
  w.same('the bars are as long as their share', await p.js(`[...${by('Can you come')}.querySelectorAll('.alf-bars li')].map((l)=>{const d=l.querySelector('div').getBoundingClientRect(),i=l.querySelector('i').getBoundingClientRect();return [l.querySelector('em').firstChild.textContent,Math.round(i.width/d.width*100)]})`), [['4', 50], ['2', 25], ['2', 25]]);
  const cols = await p.js(`[...${by('How did you like')}.querySelectorAll('.alf-columns li')].map((l)=>[+l.querySelector('em').textContent,Math.round(l.querySelector('i').getBoundingClientRect().height)])`), top = cols.reduce((a, b) => (b[0] > a[0] ? b : a)); w.check('the columns stand on zero', cols.every(([k, y]) => Math.abs(y - top[1] * k / top[0]) <= 1), cols);
  w.same('the counts are right', await p.js(`(()=>{const d=page.app.doc,[k,o]=Forms.listed(d.items).find(([,o])=>o.kind==='rating'),c=[0,0,0,0,0];for(const a of Object.values(d.answers))if(a.in[k])c[a.in[k]-1]++;return c})()`), cols.map(([k]) => k));

  await p.click('[data-k="chip:one"]'); w.check('the last one first', await p.js('document.querySelector("[data-k=which]").value==="8"')); await p.js('document.querySelector("[data-k=before]").focus()'); await p.key('ArrowLeft'); await p.key('ArrowLeft'); w.check('arrows go back', await p.js('document.querySelector("[data-k=which]").value==="6"')); await p.click('[data-k=which]'); await p.type('3'); await p.key('Enter'); await sleep(50); w.check('a number goes there', (await text()).includes('Emil'), await text());
  await p.click('[data-k=remove]'); w.same('deleted', [await n(), (await text()).includes('Emil')], [7, false]); await p.click(B('Undo', '.toast')); w.same('and back', await n(), 8);

  await p.click('[data-k="chip:table"]'); w.same('a table', await p.js('[document.querySelectorAll(".alf-all tbody tr").length,document.querySelectorAll(".alf-all thead th").length]'), [8, 2 + await p.js('Forms.listed(page.app.doc.items).filter(([,o])=>Forms.FAMILY[o.kind]).reduce((n,[,o])=>n+(o.kind==="grid"?Forms.listed(o.rows).length:1),0)')]);
  await p.js('document.querySelector(".alf-all tbody tr:nth-child(2) .alf-tool").click()'); w.same('a line deleted', await n(), 7); await p.key('z', 2); w.same('Ctrl+Z brings it back', await n(), 8); await p.click('.alf-all tbody tr:nth-child(5) td:nth-child(3)'); w.check('a click shows the whole answer', await p.js('page.app.results.view==="one" && document.querySelector("[data-k=which]").value==="5"')); await p.click('[data-k="chip:sum"]');
  await p.click(`(${by('Your name')}.querySelector('.alf-texts button'))`); w.check('a text leads to its answer', (await text()).includes('Mara')); await p.click('[data-k="chip:sum"]');

  // Deleted from the form, with its answers still there.
  await p.js('(()=>{const d=page.app.doc,[k]=Forms.listed(d.items)[1];page.app.apply(Forms.edit.removeItem(d,k))})()'); w.check('what was taken out stands at the end', (await text()).includes('Deleted from the form') && await p.js(`[...document.querySelectorAll('.alf-sums section')].at(-1).innerText.includes('Can you come?')`)); await p.click(B('Restore to the form')); w.check('it can come back', !(await text()).includes('Deleted from the form'));

  // Files.
  await p.click('[data-k=give]'); await p.click(B('For any spreadsheet.csv', '.alf-menu')); await w.until('a table', () => files('.csv').length === 1); const csv = readFileSync(`${w.dir}/${files('.csv')[0]}`, 'utf8'); w.check('with eight lines and a head', csv.trim().split('\r\n').length === 9 && csv.includes('Look after the children'), csv.slice(0, 300)); w.check('Sheets isn’t offered where it isn’t', !(await p.js('!!globalThis.Sheets')));

  // Taking no answers any more.
  await p.click('[data-k=taking]'); w.check('it can be stopped', (await p.js('page.app.doc.form.closed')) === 1 && (await text()).includes('No one can fill it in')); await p.shot('stopped'); await p.click('[data-k=taking]'); w.check('and go on', !(await p.js('page.app.doc.form.closed')));
  await p.click('[data-k=more]'); await p.click('.alf-menu button'); await p.click(B('Delete them', 'dialog')); await sleep(100); w.check('all gone', (await n()) === 0 && (await text()).includes('No answers yet')); await p.click(B('Undo', '.toast')); w.same('and all back', await n(), 8);

  // Many of them.
  const t = await p.js(`(async()=>{let d=page.app.doc;const l=Object.values(d.answers),more={...d.answers};for(let i=0;i<4000;i++)more['many'+String(i).padStart(12,'0')]={...l[i%8],at:l[0].at+i*60000};page.app.doc={...d,answers:more};const t=performance.now();page.app.draw();const a=performance.now()-t;page.app.results.go('table');const b=performance.now()-t-a;page.app.results.go('one');return [a,b,performance.now()-t-a-b].map(Math.round)})()`); w.say(`4008 answers: together ${t[0]} ms, table ${t[1]} ms, one by one ${t[2]} ms`); w.check('fast enough', Math.max(...t) < 600, t);
  await p.js('page.app.results.go("sum")'); await p.size(390, 844, true); await sleep(150); w.check('it fits a phone', await p.js('page.app.stage.scrollWidth<=390')); await p.dark(true); await p.js('page.app.stage.scrollTop=900'); await p.shot('results-phone');
});
