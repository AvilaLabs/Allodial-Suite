// Runs the real page against a real host, in a headless browser with a profile of its own. Everything is in a
// temporary folder and gone afterwards. It speaks the browser's own debugging protocol, so nothing has to be installed.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';

export const R = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const media = (n) => join(R, 'web/tests/media', n);
const SHOTS = process.env.SHOTS; // a folder for pictures of the page, if somebody wants to look
const TMP = existsSync('/dev/shm') ? '/dev/shm' : tmpdir();
const BROWSER = process.env.BROWSER || ['/usr/bin/brave-browser', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function live(name, port, steps) {
  port = +process.env.PORT || port; // for a computer where others use the usual ones
  const dir = mkdtempSync(TMP + '/allodial-live-'), procs = [], out = [];
  let bad = 0;
  const w = { dir, port, errors: [], host: null,
    check: (n, ok, extra = '') => { if (!ok) bad++; out.push(`${ok ? 'ok  ' : 'BAD '} ${n}${ok ? '' : ' ' + JSON.stringify(extra).slice(0, 600)}`); },
    async until(n, f, ms = 20000 * (process.env.PATIENCE || 1)) { const t0 = Date.now(); let v, e; for (;;) { try { e = null; v = await f(); } catch (x) { e = x.message; v = null; } if (v || Date.now() - t0 > ms) break; await sleep(100); } w.check(`${n} (${Date.now() - t0} ms)`, !!v, e || v); return v; },
    async start(cmd = ['web', dir + '/drive', String(port)], program = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive') { const p = spawn(program, cmd, { stdio: ['ignore', 'pipe', 'pipe'] }); let s = ''; p.stdout.on('data', (d) => (s += d)); p.stderr.on('data', (d) => (s += d)); w.host = p; w.said = () => s; procs.push(p); for (let i = 0; i < 50 && !/http:/.test(s); i++) await sleep(50); return s; },
    async stop() { w.host.kill('SIGKILL'); await new Promise((r) => (w.host.exitCode ?? w.host.signalCode) != null ? r() : w.host.once('exit', r)); },
    browser: (prof, more) => browser(w, procs, port, prof, more),
  };
  // Stopped from outside, it takes its browsers and its host with it.
  const end = () => { for (const p of procs) try { p.group ? process.kill(-p.pid) : p.kill(); } catch {} };
  process.on('exit', () => { for (const p of procs) try { p.group ? process.kill(-p.pid, 'SIGKILL') : p.kill('SIGKILL'); } catch {} try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} }); // also when the test itself breaks
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { end(); process.stdout.on('error', () => {}); console.log(`== ${name}: STOPPED from outside\n${out.join('\n')}`); setTimeout(() => { rmSync(dir, { recursive: true, force: true }); process.exit(1); }, 500); });
  try { await w.start(); await steps(w); } catch (e) { bad++; out.push('STOPPED ' + e.stack.split('\n').slice(0, 4).join(' | ')); let i = 0; for (const p of w.pages || []) await p.shot(`${name}-stopped${i++}`).catch(() => {}); }
  console.log(`== ${name}: ${bad} bad\n${out.join('\n')}\nerrors: ${w.errors.length ? w.errors.slice(0, 8).join('\n  ') : 'none'}`);
  bad += w.errors.length;
  end();
  await sleep(500); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} // the browser may still write its last files
  process.exit(bad ? 1 : 0);
}
async function browser(w, procs, port, old, more = []) {
  const prof = old || mkdtempSync(w.dir + '/prof-'), down = mkdtempSync(w.dir + '/down-');
  const b = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--disable-background-networking', '--disable-component-update', '--password-store=basic', '--window-size=1360,860', ...more, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  b.group = true; procs.push(b);
  const url = await new Promise((ok, no) => { let s = ''; b.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) ok(m[0]); }); setTimeout(() => no(new Error('no browser ' + s)), 15000); });
  const ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  let n = 0, B = null, watching = null, loading = false; const wait = new Map(), { errors } = w;
  const raw = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; wait.set(id, r); setTimeout(() => wait.has(id) && B?.late?.(sessionId), 3000).unref(); setTimeout(() => wait.delete(id) && r({ error: 'no answer in 15 s' }), 15000).unref(); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const note = (s) => { if (!w.quiet || !w.quiet.test(s)) errors.push(s); };
  ws.onmessage = (m) => { const d = JSON.parse(m.data), p = d.params;
    if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); }
    else if (d.method === 'Runtime.exceptionThrown') note(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && p.type === 'error') note('console: ' + p.args.map((a) => a.description || a.value).join(' '));
    else if (d.method === 'Page.javascriptDialogOpening') { note('dialog: ' + p.type); raw('Page.handleJavaScriptDialog', { accept: true }, d.sessionId); }
    else if (d.method === 'Log.entryAdded' && p.entry.level === 'error') note('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
    else if (d.method === 'HeapProfiler.addHeapSnapshotChunk') B.chunk?.(p.chunk);
    else if (d.method === 'Target.targetCreated' && p.targetInfo.type === 'shared_worker') { if (!loading) watching = watch(p.targetInfo.targetId); }
    else B?.heard?.(d);
  };
  const watch = async (targetId) => { const r = await raw('Target.attachToTarget', { targetId, flatten: true }); if (!r.result) return; B.worker = r.result.sessionId; for (const x of ['Runtime', 'Log']) raw(x + '.enable', {}, B.worker); };
  // A worker that somebody watches doesn't end with its last window, and then there is no new one either. So it is let go first, and nothing
  // is watched while a page loads.
  const loaded = async (go) => {
    await watching;
    if (B.worker) await raw('Target.detachFromTarget', { sessionId: B.worker });
    B.worker = null; loading = true;
    try { await go(); } finally { loading = false; }
    const t = (await raw('Target.getTargets')).result.targetInfos.findLast((t) => t.type === 'shared_worker');
    if (t && !B.worker) await watch(t.targetId);
  };
  await raw('Target.setDiscoverTargets', { discover: true });
  await raw('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: down });
  B = { down, prof, raw, inWorker: async (e) => (await raw('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }, B.worker)).result?.result?.value,
    async quit(crash) { ws.close(); try { process.kill(-b.pid, crash ? 'SIGKILL' : 'SIGTERM'); } catch {} await new Promise((r) => (b.exitCode ?? b.signalCode) != null ? r() : b.once('exit', r)); },
    /** The window that something in a page opens by itself. */
    async opened(what) {
      const all = async () => (await raw('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page').map((t) => t.targetId), had = await all();
      await what(); let id; await w.until('a window opens', async () => (id = (await all()).find((t) => !had.includes(t))));
      return B.window(null, id);
    },
    async window(at = `http://127.0.0.1:${port}/`, old) {
      const targetId = old || (await raw('Target.createTarget', { url: 'about:blank', newWindow: true })).result.targetId;
      const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true });
      const c = async (m, p) => { const r = await raw(m, p, sessionId); if (r.error) throw new Error(m + ' ' + JSON.stringify(r.error)); return r.result; };
      for (const d of ['Page', 'Runtime', 'Log', 'DOM']) await c(d + '.enable');
      if (process.env.LIGHT) await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      const js = async (e) => { const r = await c('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(e + ' → ' + r.exceptionDetails.exception?.description); return r.result.value; };
      // A word like this in the page is a mistake in the program, unless it is in somebody's file.
      const odd = async () => { const s = await js(`(()=>{if(!document.body)return '';const l=document.createTreeWalker(document.body,4);for(let n;(n=l.nextNode());)if(/^(null|undefined|false|true|NaN)$|\\[object |\\bNaN\\b|\\bundefined\\b/.test(n.data.trim())&&!n.parentElement.closest('script,style,ol.words,.docs-edit,.paper,.sheet,[contenteditable]'))return n.parentElement.outerHTML.slice(0,200);return ''})()`).catch(() => ''); if (s) note('a stray word: ' + s); };
      const mouse = (type, x, y, o = {}) => c('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...o });
      const t = { c, js, B, mouse, id: targetId, session: sessionId,
        close: () => raw('Target.closeTarget', { targetId }), unwatched: loaded,
        load: () => loaded(async () => { await c('Page.navigate', { url: at }); await sleep(300); }),
        // With the test words, unless a test is about the first page.
        ready: () => w.until('the page is open', () => js(`S.ready?!document.querySelector('dialog.start'):(document.querySelector('dialog.start .link')?.click(),false)`)).then(() => js(`Promise.all(Object.keys(PARTS).map(loadApp)).then(()=>1)`)), // a test may use any program right away
        names: () => js(`[...document.querySelectorAll('.item .name')].map(e=>e.textContent).sort()`),
        shot: async (f) => SHOTS && writeFileSync(`${SHOTS}/${f}.png`, Buffer.from((await c('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
        pos: (q) => js(`(()=>{const e=${q.startsWith('(') ? q : `document.querySelector(${JSON.stringify(q)})`};if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`),
        add: (files) => js(`(async()=>{const l=${JSON.stringify(files)}.map(([n,x])=>new File([typeof x==='number'?new Uint8Array(x).map((_,i)=>i*7+(i>>8)):x],n));await addReal(l)})()`),
        safe: (ms) => w.until('everything is safe', () => js(`/All changes saved|Saved on this (computer|phone)/.test($('#foot').textContent)`), ms),
  item: (name) => `([...document.querySelectorAll('.item')].find(e=>e.querySelector('.name')?.textContent===${JSON.stringify(name)}))`,
  text: (s, within = 'body') => `([...document.querySelectorAll('${within} button')].filter(e=>e.offsetParent!==null||e.closest('dialog,.popup,#toasts')).find(e=>e.textContent.trim().startsWith(${JSON.stringify(s)})))`,
  click: async (q, o = {}) => { const p = await t.pos(q); if (!p) throw new Error('not there: ' + q); await mouse('mouseMoved', ...p, { button: 'none' }); for (let i = 1; i <= (o.times || 1); i++) { await mouse('mousePressed', ...p, { ...o, clickCount: i }); await mouse('mouseReleased', ...p, { ...o, clickCount: i }); } await sleep(o.wait ?? 450); await odd(); },
  drag: async (a, b, o = {}) => { const p = Array.isArray(a) ? a : await t.pos(a), q = Array.isArray(b) ? b : await t.pos(b); await mouse('mouseMoved', ...p, { button: 'none' }); await mouse('mousePressed', ...p); for (let i = 1; i <= 12; i++) { await mouse('mouseMoved', p[0] + (q[0] - p[0]) * i / 12, p[1] + (q[1] - p[1]) * i / 12, { buttons: 1 }); await sleep(16); } if (o.mid) await o.mid(); await mouse('mouseReleased', ...q); await sleep(500); },
  program: async (k) => { await t.click('#top .apps'); await sleep(200); await t.click(`[data-own=${k}]`); },
  key: async (key, mod = 0) => { const code = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, F2: 113, Backspace: 8 }[key] || key.toUpperCase().charCodeAt(0); await c('Input.dispatchKeyEvent', { type: 'keyDown', key, windowsVirtualKeyCode: code, modifiers: mod, ...(key.length === 1 && !mod ? { text: key } : key === 'Enter' ? { text: '\r' } : {}) }); await c('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code, modifiers: mod }); await sleep(40); },
  type: (text) => c('Input.insertText', { text }),
      };
      // The app on this computer may be somebody's real one. Here its address is only written down, and an
      // empty tab opens, or the one of a test's own app.
      await c('Page.addScriptToEvaluateOnNewDocument', { source: `{const x=window.close;window.close=()=>{window.passed=true;x.call(window)};const o=window.open;window.open=(u,...r)=>{if(!String(u).startsWith('http://127.0.0.1:47110/'))return o(u,...r);window.asked=u;return o(${w.app ? `u.replace(':47110',':${w.app}')` : `'about:blank'`},...r)}}` });
      if (!old) await t.load(); (w.pages ??= []).push(t);
      return t;
    } };
  return B;
}

// Bits of script that run in the page: a file by its name, its life, its text, and a new text for it.
export const F = (n) => `[...S.files.values()].find(f=>!f.side&&cur(f)?.name===${JSON.stringify(n)})`;
export const lifeOf = (p, n) => p.js(`${F(n)}.v.map(v=>[v.act,v.name,v.size,v.gone].join(':'))`);
export const textOf = (p, n) => p.js(`(async()=>{const f=${F(n)};return (await real.open(f,cur(f))).text})()`);
export const setText = (p, n, x) => p.js(`(()=>{const f=${F(n)};change([[f,{body:words2body(${JSON.stringify(x)}),size:${x.length},ver:null}]],'edited');render()})()`);

// ---- writing at the same moment -------------------------------------------------------------------------------------

/** Several windows write contents of the same size into one file at once. Each has to have what the others wrote, and not its own in their place. */
export async function atOnce(w, windows, name = 'Same.bin') {
  const [a] = windows, abc = 'abcdef'; await a.add([[name, 'start']]); await a.safe(40000);
  const id = await a.js(`${F(name)}.id`), same = `S.files.get('${id}')`; for (const t of windows) await w.until('the file is there', () => t.js(`!!${same}`), 40000);
  for (let n = 0; n < 8; n++) await Promise.all(windows.map((t, i) => t.js(`(async()=>{const f=${same},s='${abc[i]}${n}..',o=real.withFile(new File([s],'x.bin')),m=await change([[f,{body:o,size:o.size,ver:null,on:cur(f).ver||'mine'}]],'edited');(window.wrote??=[]).push([m[f.id],s])})()`)));
  const apart = `[...S.files.values()].filter((f)=>f.v.some((v)=>v.name.startsWith(${JSON.stringify(name.split('.')[0])})&&v.name.endsWith('.bin'))&&!cur(f).gone)`;
  // A version that a window hasn't heard of yet would outlive deleting.
  const known = `JSON.stringify(${apart}.map((f)=>f.v.map((v)=>v.ver).sort()).sort())`, wrote = new Map((await Promise.all(windows.map((t) => t.js('wrote')))).flat());
  await sleep(1500); await w.until('all have heard of the same versions', async () => { const l = await Promise.all(windows.map((t) => t.js(known))); return new Set(l).size === 1 && !/null/.test(l[0]); }, 40000);
  const wrong = []; for (const [i, t] of windows.entries()) for (const [ver, says] of await t.js(`Promise.all(${same}.v.map(async(v)=>[v.ver,await(await real.blob(v)).text()]))`)) if (wrote.has(ver) && wrote.get(ver) !== says) wrong.push(`${abc[i]} reads ${says} and not ${wrote.get(ver)}`);
  w.check('each window reads what the others wrote', wrote.size === 8 * windows.length && !wrong.length, [wrote.size, wrong]);
  for (const [i, t] of windows.entries()) await w.until(`the other versions aren’t files of their own in window ${i + 1}`, () => t.js(`${apart}.length>1&&${apart}.filter((f)=>!f.side).length===1`));
  await a.js(`remove(${apart}.map((f)=>f.id))`); for (const t of windows) await w.until('they are deleted', () => t.js(`!${apart}.length`), 40000);
}

const paragraph = (i) => `[...document.querySelectorAll('dialog.viewer .docs-edit p')][${i}]`;
/** How a program is tried by that: a new file, when it is open, what a window changes in the round `n`, what is in it, and what has to be. */
const PROGRAM = {
  doc: (many) => ({ name: 'Same.aldoc', ready: `document.querySelectorAll('dialog.viewer .docs-edit p').length>=${many}`,
    make: `(async()=>{const b=await Docs.imports.txt(new TextEncoder().encode(${JSON.stringify([...'abcdef'.slice(0, many)].map((x) => x.repeat(12)).join('\n'))}));add('doc','Same.aldoc',holding(Docs,b),b.length);render()})()`,
    async change(t, i, n) { await t.js(`(()=>{$('dialog.viewer .docs-edit').focus();const l=document.createTreeWalker(${paragraph(i)},4);let at=${n},e;while((e=l.nextNode())&&at>=e.length)at-=e.length;getSelection().setBaseAndExtent(e,at,e,at+1)})()`); await sleep(30); await t.type('ABCDEF'[i]); },
    all: `[...document.querySelectorAll('dialog.viewer .docs-edit p')].slice(0,${many}).map((p)=>p.textContent).join()`, right: (s) => s === [...'ABCDEF'.slice(0, many)].map((x) => x.repeat(12)).join() }),
  sheet: (many) => ({ name: 'Same.alsheet', ready: `document.activeElement?.closest('dialog.viewer .als')!=null`,
    make: `(async()=>{const b=await Sheets.readCsv(new TextEncoder().encode(${JSON.stringify((Array(many).fill(0).join() + '\n').repeat(12))}),'Same');add('sheet','Same.alsheet',holding(Sheets,b),b.length);render()})()`,
    async change(t, i, n) { if (!n) for (let k = 0; k < i; k++) await t.key('ArrowRight'); await t.type(String(i + 1)); await t.key('Enter'); },
    all: `(()=>{const f=${F('Same.alsheet')};return bytesOf(f,cur(f)).then((b)=>Sheets.text(b))})()`, right: (s) => '123456'.slice(0, many).split('').every((x) => s.split(x).length === 13) && !s.includes('0') }),
};
/** The same with a program that is open in all of them: each changes one letter, again and again. In the end all changes are there. */
export async function lettersAtOnce(w, windows, kind) {
  const { name, ready, make, change, all, right } = PROGRAM[kind](windows.length), [a] = windows;
  await a.js(make); await a.safe(40000);
  for (const t of windows) { await w.until(`${name} is there`, () => t.js(`!!${F(name)}`), 40000); const at = `(itemOf(${F(name)}.id))`; await t.js(`${at}.scrollIntoView({block:'center'})`); await sleep(200); await t.click(at, { times: 2, wait: 500 }); await w.until('it opens', () => t.js(ready)); }
  let alike = 0;
  for (let n = 0; n < 12; n++) {
    for (const [i, t] of windows.entries()) await change(t, i, n);
    const sizes = await Promise.all(windows.map((t) => t.js(`(async()=>{const p=$('dialog.viewer').program,done=p.save();const s=cur(${F(name)}).size;await done;return s})()`)));
    if (new Set(sizes).size < sizes.length) alike++;
    if (n % 3 === 2) await sleep(400); // sometimes they hear of each other before they go on
  }
  w.check('many of the contents had the same size', alike >= 4, alike);
  for (const t of windows) await w.until(`every change is in ${name}`, () => t.js(all).then(right), 40000);
  for (const t of windows) { await t.click('.viewbar [aria-label=Close]'); await w.until('it closes', () => t.js(`!$('dialog.viewer')`)); }
  await w.until('one file, without a conflict', async () => (await Promise.all(windows.map((t) => t.js(`!${F(name)}.clash&&![...S.files.values()].some((f)=>f.side&&!cur(f).gone)`)))).every(Boolean), 40000);
  let said; await w.until('the same version for all, with the same in it', async () => (said = await Promise.all(windows.map((t) => t.js(`(async()=>{const f=${F(name)};return cur(f).ver+' '+programOf(f).text(await bytesOf(f,cur(f)))})()`)))) && new Set(said).size === 1, 60000);
}
