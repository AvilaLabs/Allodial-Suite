// Runs the page of Notes in a headless browser with a profile of its own, from a small server with the same rules as the real one.
// It speaks the browser's own debugging protocol, so nothing has to be installed. Like ../../tests/live.mjs.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.SHOTS; // a folder for pictures of the page, if somebody wants to look
const TMP = existsSync('/dev/shm') ? '/dev/shm/allodial-notes' : join(tmpdir(), 'allodial-notes');
const BROWSER = process.env.BROWSER || ['/usr/bin/brave-browser', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync);
const RULES = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-src blob:; font-src 'self'; worker-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const KINDS = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg' };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `change` can give other bytes for a file, by its path. */
export async function live(name, port, steps, change) {
  mkdirSync(TMP, { recursive: true });
  const dir = mkdtempSync(TMP + '/live-'), out = [];
  let bad = 0, b;
  const server = createServer((q, r) => {
    const path = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)), file = join(WEB, path.endsWith('/') ? path + 'index.html' : path), kind = KINDS[file.split('.').pop()];
    if (!file.startsWith(WEB) || !kind || !existsSync(file)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': kind, 'content-security-policy': RULES, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' });
    r.end(change ? change(path, readFileSync(file)) : readFileSync(file));
  });
  await new Promise((ok, no) => { server.on('error', no); server.listen(port, '127.0.0.1', ok); });
  const w = { dir, errors: [], says: [],
    check: (n, ok, extra = '') => { if (!ok) bad++; out.push(`${ok ? 'ok  ' : 'BAD '} ${n}${ok ? '' : ' ' + JSON.stringify(extra)?.slice(0, 900)}`); },
    say: (s) => out.push('     ' + s),
    async until(n, f, ms = 6000) { const t0 = Date.now(); let v, e; for (;;) { try { e = null; v = await f(); } catch (x) { e = x.message; v = null; } if (v || Date.now() - t0 > ms) break; await sleep(30); } w.check(n, !!v, e || v); return v; } };
  // Stopped from outside, it takes its own browser with it.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { try { process.kill(-b.p.pid); } catch {} setTimeout(() => { rmSync(dir, { recursive: true, force: true }); process.exit(1); }, 300); });
  try { b = await browser(w, dir); w.window = (o) => page(w, b, port, o); await steps(w); } catch (e) { bad++; out.push('STOPPED ' + e.stack.split('\n').slice(0, 4).join(' | ')); await w.page?.shot(`${name}-stopped`).catch(() => {}); }
  if (w.errors.length) bad++;
  console.log(`== ${name}: ${bad} bad\n${out.join('\n')}\nerrors: ${w.errors.length ? w.errors.slice(0, 8).join('\n  ') : 'none'}`);
  try { process.kill(-b.p.pid); } catch {}
  server.close();
  await sleep(300); rmSync(dir, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
}
async function browser(w, dir) {
  const p = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir + '/profile', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--password-store=basic', '--window-size=1360,860', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  const url = await new Promise((ok, no) => { let s = ''; p.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) ok(m[0]); }); setTimeout(() => no(new Error('no browser ' + s)), 20000).unref(); });
  const ws = new WebSocket(url);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const wait = new Map(), raw = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; wait.set(id, r); setTimeout(() => wait.delete(id) && r({ error: 'no answer in 40 s' }), 40000).unref(); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data), q = d.params, note = (s) => { if (!w.quiet?.test(s)) w.errors.push(s); };
    if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') note(q.exceptionDetails.exception?.description || q.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && q.type === 'error') note('console: ' + q.args.map((a) => a.description || a.value).join(' '));
    else if (d.method === 'Log.entryAdded' && q.entry.level === 'error') note('log: ' + q.entry.text + ' ' + (q.entry.url || ''));
    else if (d.method === 'Page.javascriptDialogOpening') raw('Page.handleJavaScriptDialog', { accept: true }, d.sessionId);
  };
  await raw('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  return { p, raw };
}
const CODES = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Backspace: 8, Tab: 9, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
export const CTRL = 2, ALT = 1, SHIFT = 8;
async function page(w, b, port, { width = 1360, height = 860, dark = false, path = '/notes/', phone = false, load = true } = {}) {
  const { result: { targetId } } = await b.raw('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await b.raw('Target.attachToTarget', { targetId, flatten: true });
  const c = async (m, p) => { const r = await b.raw(m, p, sessionId); if (r.error) throw new Error(m + ' ' + JSON.stringify(r.error)); return r.result; };
  for (const d of ['Page', 'Runtime', 'Log', 'DOM']) await c(d + '.enable');
  await c('Emulation.setFocusEmulationEnabled', { enabled: true });
  const js = async (e) => { const r = await c('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(e.slice(0, 200) + ' → ' + r.exceptionDetails.exception?.description); return r.result.value; };
  const t = w.page = { c, js,
    size: (width, height, phone = false) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone }),
    look: (dark, still = false) => c('Emulation.setEmulatedMedia', { media: '', features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: still ? 'reduce' : 'no-preference' }] }),
    load: async () => { await c('Page.navigate', { url: `http://127.0.0.1:${port}${path}` }); await t.ready(); },
    ready: () => w.until('the page is open', () => js(path !== '/notes/' ? `!!document.querySelector('#list, #page')` : `!!Notes.now()?.view&&!!document.querySelector('.nt-card')`), 15000),
    shot: async (f) => SHOTS && (mkdirSync(SHOTS, { recursive: true }), writeFileSync(`${SHOTS}/${f}.png`, Buffer.from((await c('Page.captureScreenshot', { format: 'png' })).data, 'base64'))),
    mouse: (type, x, y, o = {}) => c('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !o.buttons ? 'none' : 'left', clickCount: 1, ...o }),
    pos: (q) => js(`(()=>{const e=${q.startsWith('(') ? q : `document.querySelector(${JSON.stringify(q)})`};if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`),
    click: async (q, o = {}) => { const p = Array.isArray(q) ? q : await t.pos(q); if (!p) throw new Error('not there: ' + q); await t.mouse('mouseMoved', ...p); for (let i = 1; i <= (o.times || 1); i++) { await t.mouse('mousePressed', ...p, { ...o, clickCount: i }); await t.mouse('mouseReleased', ...p, { ...o, clickCount: i }); } await sleep(o.wait ?? 60); },
    drag: async (p, q, n = 8) => { await t.mouse('mouseMoved', ...p); await t.mouse('mousePressed', ...p); for (let i = 1; i <= n; i++) await t.mouse('mouseMoved', p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n, { buttons: 1, button: 'left' }); await t.mouse('mouseReleased', ...q); await sleep(60); },
    key: async (key, modifiers = 0, code) => { const n = CODES[key] || key.toUpperCase().charCodeAt(0), base = { key, code: code || (/^\d$/.test(key) ? 'Digit' + key : /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : key), windowsVirtualKeyCode: n, modifiers }; await c('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(modifiers & ~SHIFT ? {} : key.length === 1 ? { text: key } : key === 'Enter' ? { text: '\r' } : {}), ...(COMMANDS[`${modifiers} ${key}`] ? { commands: [COMMANDS[`${modifiers} ${key}`]] } : {}) }); await c('Input.dispatchKeyEvent', { type: 'keyUp', ...base }); },
    /** Every letter as a key, as a hand would do it. */
    type: async (text) => { for (const x of text) if (x === '\n') await t.key('Enter'); else await c('Input.dispatchKeyEvent', { type: 'keyDown', key: x, text: x, windowsVirtualKeyCode: /[a-z0-9 ]/i.test(x) ? x.toUpperCase().charCodeAt(0) : 0 }).then(() => c('Input.dispatchKeyEvent', { type: 'keyUp', key: x })); },
    button: (s, within = 'body') => `([...document.querySelectorAll('${within} button')].find(e=>e.offsetParent!==null&&(e.textContent.trim()===${JSON.stringify(s)}||e.getAttribute('aria-label')===${JSON.stringify(s)})))`,
    /** Opens a board. `notes` is code that gives a list of notes, with `F` for the format and `say` for a line. */
    open: async (notes, o = '{}') => { await js(`(async()=>{const F=Notes.format,{say}=F,l=(${notes});await Notes.page.show(F.write(F.make({labels:new Map([['l1','Home'],['l2','Work']]),notes:l.map((n,i)=>F.note({id:'n'+i,made:i+1,at:i+1,...n}))})),'Test',null,${o})})()`); await w.until('it opened', () => js(`!!Notes.now()?.view&&Notes.now().board.notes.length>=0`)); await sleep(80); },
    /** The notes in the memory, each as a line of text. `+` is a ticked item, `o` one that isn't, and `>` indents. */
    notes: () => js(`Notes.now().board.notes.map(n=>[n.title,...n.body.map(l=>'>'.repeat(l.a.in||0)+({check:l.a.done?'+ ':'o ',bullet:'- ',number:'1 ',h1:'# ',h2:'## '}[l.a.is]||'')+Notes.format.plain(l.runs))].join('|'))`),
    cards: () => js(`[...document.querySelectorAll('.nt-board>.nt-card:not(.leaves)')].sort((a,b)=>a.getAttribute('aria-posinset')-b.getAttribute('aria-posinset')).map(e=>(e.querySelector('h3')||e.querySelector('.ln')||{}).textContent)`),
    card: (s) => `([...document.querySelectorAll('.nt-board>.nt-card')].find(e=>e.textContent.includes(${JSON.stringify(s)})))`,
    line: (s) => `([...document.querySelectorAll('.nt-edit .ln')].find(e=>e.textContent===${JSON.stringify(s)}))`,
    is: (e) => js(`(()=>{const a=Notes.now(),w=a.writer;return ${e}})()`),
  };
  await t.size(width, height, phone);
  await t.look(dark);
  if (load) await t.load();
  return t;
}
const COMMANDS = { '0 Backspace': 'deleteBackward', '0 Delete': 'deleteForward', '2 Backspace': 'deleteWordBackward', '2 Delete': 'deleteWordForward', '0 ArrowLeft': 'moveLeft', '0 ArrowRight': 'moveRight', '0 ArrowUp': 'moveUp', '0 ArrowDown': 'moveDown', '8 ArrowLeft': 'moveLeftAndModifySelection', '8 ArrowRight': 'moveRightAndModifySelection', '8 ArrowDown': 'moveDownAndModifySelection', '0 Home': 'moveToBeginningOfLine', '0 End': 'moveToEndOfLine', '8 End': 'moveToEndOfLineAndModifySelection' };
