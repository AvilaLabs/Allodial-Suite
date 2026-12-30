// How fast and how large every program is, all of them measured in the same way inside of a real Drive with a real host.
//
//     FILES=folder OUT=figures node web/tests/speed.mjs note        one program, which takes a few minutes
//
//     FILES=folder                 the made-up files stay there and are used again
//     OUT=file                     each figure is added to it as soon as it is there. The table has everything in the file, so rounds can be
//                                  made one by one, and nothing is lost when one stops
//     SIZES=empty,ordinary,large   which files. `large` makes 10,000 pictures and 50,000 mails first, about 900 MB at the host
//     ROUNDS=1                     how often everything is done
//     OTHER=/path/allodial-drive   another program to compare with. Both take turns, and each round begins with the other one
//
// The table has the middle of all rounds, and the least and the most.
//
// A computer that does other things as well makes every clock on the wall wrong. So most of this counts the time of the processor in the page's
// own thread, which has the scripts, the layout and the drawing in it, and things that can be counted: elements, listeners, timers and bytes.
import { appendFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { live, sleep, R } from './live.mjs';
import { watch } from './stuck.mjs';
import { fill, long, PICTURES, FILES } from './speed-files.mjs';

const PORT = 7700, ROUNDS = +process.env.ROUNDS || 1, OUT = process.env.OUT, OTHER = process.env.OTHER, WANT = process.argv.slice(2), PARTS = (process.env.SIZES || 'empty,ordinary').split(',');
const LETTERS = 'and so it goes on ', CTRL = 2;
const click = (q) => async (t) => { await t.click(q); };
/** Where the first thing is that can be used, how somebody begins to type, what is scrolled, and what is dragged. */
const PROGRAMS = {
  drive: { shown: '#list .item', scroll: '#scroll', begin: click('input[type=search]'), drag: '#list .item' },
  doc: { shown: '.docs-leaf .para, .docs-edit .para', scroll: '.docs-scroll', begin: click('(document.querySelectorAll(".docs-edit .para")[2]||document.querySelector(".docs-edit .para"))'), drag: '(document.querySelectorAll(".docs-edit .para")[2]||document.querySelector(".docs-edit .para"))' },
  sheet: { shown: '.als-scroller', scroll: '.als-scroller', begin: async () => {}, keys: ['1', '2', '3', 'Enter'], drag: '.als-scroller' },
  deck: { shown: '.sl-over > .sl-o', scroll: '.sl-list', begin: async (t) => { await t.click('.sl-over > .sl-o', { times: 2 }); }, drag: '.sl-over > .sl-o' },
  form: { shown: '.alf-card, .alf-h1', scroll: '.alf-stage', begin: click('.alf-h1'), drag: '.alf-grip' },
  note: { shown: '.nt-scroll', scroll: '.nt-scroll', begin: async (t) => { if (await t.pos('.nt-card')) await t.click('.nt-card .nt-text'); else await t.key('n'); await sleep(400); }, end: async (t) => { await t.key('Escape'); await sleep(400); }, drag: '.nt-card .nt-text' },
  contacts: { shown: '.alc', scroll: '.alc-scroll', begin: click('.alc input'), words: 'petra', drag: null },
  calendar: { shown: '.alcal-col, .alcal-head', scroll: '.alcal-scroll', begin: click('.alcal input'), words: 'garden', drag: '.alcal-ev' },
  pdf: { shown: '.alpdf-sheet.drawn', scroll: '.alpdf-view', begin: async (t) => { await t.click('.alpdf-paper'); await t.key('f', CTRL); await sleep(300); }, words: 'garden', end: async (t) => { await t.key('Escape'); }, drag: '.alpdf-paper' },
  photos: { shown: '.alp-tile.there', scroll: '.alp-scroll', begin: click('.alp input'), words: 'november', drag: null },
  mail: { shown: '.almail-row, .almail-list > *', scroll: '.almail-list', begin: click('.almail input'), words: 'kalomi', drag: null },
};
/** What the page does by itself is counted, so that nobody has to believe a clock. */
const WATCH = `{window.woke={timeout:0,interval:0,frame:0};for(const [n,k] of [['setTimeout','timeout'],['setInterval','interval'],['requestAnimationFrame','frame']]){const own=window[n];window[n]=(f,...r)=>own.call(window,typeof f==='function'?function(...a){woke[k]++;return f.apply(this,a)}:f,...r)}
  window.T=[];addEventListener('keydown',()=>{const a=performance.now();requestAnimationFrame(()=>{const c=new MessageChannel();c.port1.onmessage=()=>T.push(performance.now()-a);c.port2.postMessage(0)})},true);
  window.film=()=>{const l=[];let last=performance.now(),on=true;const f=(n)=>{l.push(n-last);last=n;if(on)requestAnimationFrame(f)};requestAnimationFrame(f);return ()=>{on=false;return l.slice(1)}};
  window.after=(f)=>new Promise((r)=>{const c=new MessageChannel();c.port1.onmessage=()=>r();requestAnimationFrame(()=>c.port2.postMessage(0))})}`;
const mid = (l, k = 0.5) => (l.length ? [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * k))] : null);

function measuring(t) {
  const { raw } = t.B, m = {
    async counts() { const l = (await t.c('Performance.getMetrics')).metrics, g = (n) => l.find((x) => x.name === n)?.value; return { task: g('TaskDuration') * 1e3, script: g('ScriptDuration') * 1e3, layouts: g('LayoutCount'), styles: g('RecalcStyleCount'), nodes: g('Nodes'), listeners: g('JSEventListeners') }; },
    async spent(f) { const a = await m.counts(); await f(); const b = await m.counts(); return Object.fromEntries(Object.keys(a).map((k) => [k, b[k] - a[k]])); },
    /** What is still held after everything that can go is gone. */
    async held() {
      for (let i = 0; i < 3; i++) { await t.c('HeapProfiler.collectGarbage'); await sleep(60); }
      const u = await t.c('Runtime.getHeapUsage'), c = await m.counts();
      return { heap: u.usedSize / 1e6, outside: ((u.backingStorageSize || 0) + (u.embedderHeapUsedSize || 0)) / 1e6, nodes: c.nodes, listeners: c.listeners, all: await m.all() };
    },
    pids: async () => (await raw('SystemInfo.getProcessInfo')).result.processInfo.map((p) => [p.id, p.type]),
    /** The memory of the whole browser, where what several of its processes share counts once. */
    async all() { let n = 0; for (const [id] of await m.pids()) try { n += +/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${id}/smaps_rollup`, 'utf8'))[1]; } catch {} return n / 1e3; },
    /** The time of the processor of the browser, in milliseconds. It is counted in steps of ten. */
    async ticks() { let n = 0; for (const [id] of await m.pids()) try { const s = readFileSync(`/proc/${id}/stat`, 'utf8').split(') ')[1].split(' '); n += (+s[11] + +s[12]) * 10; } catch {} return n; },
    async quiet(ms) {
      const w = await t.js('({...woke})'), a = await m.counts(), p = await m.ticks(); await sleep(ms);
      const b = await m.counts(), q = await m.ticks(), v = await t.js('({...woke})'), s = ms / 1e3;
      return { page: (b.task - a.task) / s, browser: (q - p) / s, timers: Object.keys(w).map((k) => (v[k] - w[k]) / s).reduce((x, y) => x + y, 0), layouts: (b.layouts - a.layouts) / s };
    },
  };
  return m;
}

async function start(t, m) {
  await t.load();
  const t0 = Date.now();
  while (!(await t.js(`typeof S!=='undefined'&&S.ready&&(document.querySelectorAll('#list .item').length>0||!S.files.size)`).catch(() => false))) { if (Date.now() - t0 > 120e3) throw new Error(`Drive doesn’t open: ${await t.js(`JSON.stringify({ready:S.ready,trouble:S.trouble,online:S.online,files:S.files.size,items:document.querySelectorAll('#list .item').length,view:S.view,start:document.querySelector('dialog.start')?.textContent.slice(0,80)})`).catch((e) => e.message)}, worker ${await Promise.race([t.B.inWorker('JSON.stringify([windows.size,!!view,state])'), sleep(3000)])}`); await t.js(`document.querySelector('dialog.start .link')?.click()`).catch(() => {}); await sleep(20); }
  const seen = await t.js('performance.now()');
  await sleep(1500);
  const loaded = await t.js(`(()=>{const l=performance.getEntriesByType('resource');return {files:l.length,bytes:l.reduce((n,x)=>n+x.decodedBodySize,0),scripts:l.filter((x)=>x.initiatorType==='script').length}})()`), c = await m.counts();
  return { seen, cpu: c.task, layouts: c.layouts, ...loaded, ...(await m.held()) };
}

async function one(t, m, kind, size) {
  const P = PROGRAMS[kind], out = {}, place = async (q) => t.pos(q), drive = kind === 'drive';
  const file = `[...S.files.values()].find((f)=>f.type==='${kind}'&&!f.side&&cur(f).name.startsWith('${kind} ${size}.'))`;
  // The page of Drive shows the folder with the texts, and with the large files the one with all the pictures.
  const show = drive ? `go('files',[...S.files.values()].find((f)=>f.type==='folder'&&cur(f).name==='${size === 'large' ? 'Pictures' : 'Texts'}').id)` : kind === 'mail' ? 'Mail.drive.show()' : kind === 'photos' ? `openApp('photos')` : `view(${file})`;
  const shut = drive ? `go('files')` : kind === 'mail' ? 'Mail.drive.hide()' : `document.querySelector('dialog.viewer').leave()`;
  const open = async () => {
    let ms; const c = await m.spent(async () => { ms = await long(t, `(async()=>{const a=performance.now(),f=film();${show};while(!document.querySelector(${JSON.stringify(drive ? P.shown : P.shown.split(',').map((q) => `dialog.viewer ${q.trim()}`).join())}))await new Promise((r)=>requestAnimationFrame(r));await after();const b=performance.now()-a;await new Promise((r)=>setTimeout(r,900));return [b,Math.max(...f())]})()`, null, 60e3); });
    return { ms: ms[0], frame: ms[1], cpu: c.task, layouts: c.layouts };
  };
  const close = async () => { await long(t, `(async()=>{await ${shut};while(document.querySelector('dialog.viewer'))await new Promise((r)=>setTimeout(r,20));await new Promise((r)=>setTimeout(r,500))})()`, null, 30e3); };
  const wheel = async (n, y) => { const p = await place(P.scroll); if (!p) return; for (let i = 0; i < n; i++) { t.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: y }).catch(() => {}); await sleep(16); } await sleep(250); };
  const type = async (n, wait, each) => {
    const words = P.keys || [...(P.words || LETTERS)];
    for (let i = 0; i < n; i++) {
      const round = Math.floor(i / words.length), k = P.words && round % 2 ? 'Backspace' : words[i % words.length], a = each && await m.counts(); // a search is typed and taken away again
      await t.key(k); await sleep(wait);
      if (each) each.push((await m.counts()).task - a.task);
    }
  };

  out.before = await m.held();
  out.cold = await open(); await close(); out.warm = await open();
  out.opened = await m.held();
  out.quiet = await m.quiet(3000);
  // Scrolling, beside the same number of frames in which nothing moves.
  { const n = 60; let l; await t.js('window.stop=film();0'); const c = await m.spent(() => wheel(n, 240)); l = await t.js('stop()');
    out.scroll = { cpu: c.task / l.length, layouts: c.layouts / l.length, worst: Math.max(...l), late: l.filter((x) => x > 25).length / l.length * 100, frames: l.length }; await wheel(6, -4000); }
  if (P.drag && await place(P.drag)) {
    const a = await place(P.drag); await t.js('window.stop=film();0'); await t.mouse('mouseMoved', ...a, { button: 'none' });
    const c = await m.spent(async () => { await t.mouse('mousePressed', ...a); for (let i = 1; i <= 40; i++) { await t.mouse('mouseMoved', a[0] + i * 4, a[1] + i * 3, { buttons: 1 }); await sleep(12); } await t.key('Escape'); await t.mouse('mouseReleased', a[0], a[1]); await sleep(300); }), l = await t.js('stop()');
    out.drag = { cpu: c.task / 40, worst: Math.max(...l), late: l.filter((x) => x > 25).length / l.length * 100 };
  }
  await P.begin(t); await t.js('T.length=0;0');
  { const each = [], none = []; for (let i = 0; i < 20; i++) { const a = await m.counts(); await sleep(60); none.push((await m.counts()).task - a.task); } await type(P.words ? 4 * P.words.length : 40, 60, each); const base = mid(none), l = await t.js('T');
    out.key = { cpu: mid(each) - base, most: mid(each, 0.95) - base, frame: mid(l), slowest: mid(l, 0.95) }; }
  // As much as somebody does in some minutes, in one go.
  for (let i = 0; i < 3; i++) { await type(P.words ? 2 * P.words.length : 60, 8); if (P.end && i === 2) await P.end(t); }
  for (let i = 0; i < 3; i++) { await wheel(20, 900); await wheel(20, -900); }
  await sleep(2000);
  out.used = await m.held();
  await close(); await sleep(400); out.closed = await m.held();
  const TIMES = 3; for (let i = 0; i < TIMES; i++) { await open(); await close(); }
  out.again = await m.held();
  out.each = { heap: (out.again.heap - out.closed.heap) / TIMES, nodes: (out.again.nodes - out.closed.nodes) / TIMES, listeners: (out.again.listeners - out.closed.listeners) / TIMES, outside: (out.again.outside - out.closed.outside) / TIMES };
  // Another tab in front of it, with the file open.
  await open();
  const { result: { targetId } } = await t.B.raw('Target.createTarget', { url: 'about:blank' });
  await t.B.raw('Target.activateTarget', { targetId }); await sleep(1500);
  out.away = { hidden: await t.js('document.hidden'), ...(await m.quiet(3000)) };
  await t.B.raw('Target.closeTarget', { targetId }); await t.B.raw('Target.activateTarget', { targetId: t.id }); await sleep(300);
  await close();
  return out;
}

/** What the table says of each program: the name of the figure, where it is, and how many digits come after the point. */
const COLUMNS = [
  ['open ms', (x) => x.cold.ms], ['its CPU', (x) => x.cold.cpu], ['again', (x) => x.warm.ms], ['key to frame', (x) => x.key.frame], ['95 % of them', (x) => x.key.slowest], ['key CPU', (x) => x.key.cpu, 1],
  ['scroll CPU a frame', (x) => x.scroll?.cpu, 1], ['late %', (x) => x.scroll?.late], ['longest frame', (x) => x.scroll?.worst], ['drag CPU a move', (x) => x.drag?.cpu, 1],
  ['heap MB before', (x) => x.before.heap], ['open', (x) => x.opened.heap], ['used', (x) => x.used.heap], ['closed', (x) => x.closed.heap], ['KB more each time', (x) => x.each.heap * 1e3], ['elements', (x) => x.each.nodes], ['listeners', (x) => x.each.listeners],
  ['browser MB used', (x) => x.used.all], ['closed', (x) => x.closed.all], ['idle ms a second', (x) => x.quiet.page, 1], ['hidden', (x) => x.away.page, 1], ['browser hidden', (x) => x.away.browser, 1],
];
const STARTS = [['usable after ms', (x) => x.seen], ['CPU ms', (x) => x.cpu], ['files', (x) => x.files], ['MB of them', (x) => x.bytes / 1e6, 1], ['heap MB', (x) => x.heap], ['elements', (x) => x.nodes], ['listeners', (x) => x.listeners], ['browser MB', (x) => x.all]];
/** The middle, and in brackets the least and the most. */
function among(l, of, d = 0) { const v = l.map(of).filter((x) => x != null && !Number.isNaN(x)).sort((a, b) => a - b), n = (x) => x.toFixed(d); return !v.length ? '' : v.length === 1 || n(v[0]) === n(v.at(-1)) ? n(v[v.length >> 1]) : `${n((v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2)} (${n(v[0])} to ${n(v.at(-1))})`; }
function table(rows, columns) { const l = [columns.map((c) => c[0]), ...rows.map((r) => columns.map((c) => String(c[1](r))))], w = columns.map((_, i) => Math.max(...l.map((r) => r[i].length))); return l.map((r) => '| ' + r.map((s, i) => s.padEnd(w[i])).join(' | ') + ' |').join('\n').replace('\n', '\n|' + w.map((x) => '-'.repeat(x + 2)).join('|') + '|\n'); }
await live('speed', PORT, async (w) => {
  const keep = process.env.FILES || w.dir, all = [], own = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', kinds = Object.keys(PROGRAMS).filter((k) => !WANT.length || WANT.includes(k));
  const kept = () => (OUT && existsSync(OUT) ? readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map((x) => JSON.parse(x)) : all), add = (x) => (OUT ? appendFileSync(OUT, JSON.stringify(x) + '\n') : all.push(x));
  mkdirSync(keep, { recursive: true });
  for (const large of [false, true]) {
    const sizes = PARTS.filter((s) => (s === 'large') === large), at = `${keep}/${large ? 'large' : 'small'}`;
    if (!sizes.length) continue;
    const host = async (program) => { await w.stop(); await w.start(['web', at, String(w.port)], program); };
    if (!existsSync(at)) { await host(own); const b = await w.browser(), t = await b.window(); await t.ready(); const t0 = Date.now(); await fill(t, large, (s) => console.error(`${((Date.now() - t0) / 1e3).toFixed(0)} s ${s}`)); if (kinds.includes('photos')) { // so that they are known already, as on any day but the first
      await t.js(`openApp('photos')`); await sleep(8000); await w.until('Photos has seen every picture', () => t.js(`document.querySelectorAll('.alp-tile.there').length>8&&!/Reading [\\d,]+ picture/.test(document.querySelector('dialog.viewer').textContent)`), 1800e3); await sleep(8000); await t.js(`document.querySelector('dialog.viewer').leave()`); await sleep(6000); } await b.quit(); w.pages.length = 0; }
    for (let i = 0; i < ROUNDS; i++) for (const which of OTHER ? (kept().filter((x) => x.kind === kinds[0] && x.size === sizes.at(-1)).length % 4 < 2 ? ['before', 'now'] : ['now', 'before']) : ['now']) {
      await host(which === 'before' ? OTHER : own);
      const b = await w.browser(), t = await b.window(), m = measuring(t);
      await watch(t, (s) => console.error(`${which}, the page doesn’t answer: ${s}`));
      await t.c('Performance.enable', { timeDomain: 'threadTicks' }); await t.c('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
      for (const kind of kinds) for (const size of kind === 'drive' || kind === 'photos' || kind === 'mail' ? sizes.filter((s) => s !== 'empty') : sizes) {
        const load = +readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
        try { const s = await start(t, m); add({ kind, size, which, load, start: s, ...(await one(t, m, kind, size)) }); } catch (e) { w.check(`${kind} ${size}`, false, e.stack); }
        console.error(`${which} ${kind} ${size}, load ${load}`);
      }
      await b.quit(); w.pages.length = 0;
    }
  }
  const by = (key) => Object.entries(Object.groupBy(kept(), key)).sort(([a], [b]) => (a < b ? -1 : 1)), rows = (groups, columns) => table(groups.map(([name, l]) => ({ name, l })), [['', (x) => `${x.name}, ${x.l.length}`], ...columns.map(([title, of, d]) => [title, (x) => among(x.l, of, d)])]);
  console.log(`\nDrive itself, from the empty page to the first files\n${rows(by((x) => `${x.size === 'large' ? 'large' : 'ordinary'} ${x.which}`), STARTS.map(([a, of, d]) => [a, (x) => of(x.start), d]))}\n\n${rows(by((x) => `${x.kind} ${x.size} ${x.which}`), COLUMNS)}\n`);
});
