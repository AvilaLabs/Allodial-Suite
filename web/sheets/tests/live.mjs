// Runs the page in a headless browser with a profile of its own, over the browser's debugging protocol, so nothing has to be
// installed. A small server gives out web/ under the same rules as the real one. Everything it writes is gone afterwards.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

export const WEB = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.SHOTS; // a folder for pictures of the page, if somebody wants to look
const TMP = existsSync('/dev/shm') ? '/dev/shm/allodial-sheets' : join(tmpdir(), 'allodial-sheets');
const BROWSER = process.env.BROWSER || ['/usr/bin/brave-browser', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync);
// The same as PAGE_RULES in drive/src/main.rs.
const RULES = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-src blob:; font-src 'self'; worker-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const KINDS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function live(name, port, steps, { size = '1360,860' } = {}) {
  mkdirSync(TMP, { recursive: true });
  const dir = mkdtempSync(TMP + '/live-'), out = [], errors = [], pages = [];
  let bad = 0, browser;
  const server = createServer((q, a) => {
    const path = normalize(decodeURIComponent(q.url.split('?')[0])), file = join(WEB, path.endsWith('/') ? path + 'index.html' : path);
    if (!file.startsWith(WEB) || !KINDS[extname(file)] || !existsSync(file)) { a.writeHead(404); return a.end(); }
    a.writeHead(200, { 'content-type': KINDS[extname(file)], 'content-security-policy': RULES, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
    a.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const w = { dir, errors,
    check: (n, ok, extra = '') => { if (!ok) bad++; out.push(`${ok ? 'ok  ' : 'BAD '} ${n}${ok ? '' : ' ' + JSON.stringify(extra)?.slice(0, 600)}`); },
    same: (n, got, want) => w.check(n, JSON.stringify(got) === JSON.stringify(want), { got, want }),
    say: (s) => out.push('     ' + s),
    async until(n, f, ms = 8000) { const t0 = Date.now(); let v, e; for (;;) { try { e = null; v = await f(); } catch (x) { e = x.message; v = null; } if (v || Date.now() - t0 > ms) break; await sleep(40); } w.check(`${n} (${Date.now() - t0} ms)`, !!v, e || v); return v; },
  };
  try {
    browser = await start(dir, port, size, errors);
    w.window = async (path) => { const p = await browser.window(path); pages.push(p); return p; };
    w.raw = browser.raw;
    await steps(w);
  } catch (e) { bad++; out.push('STOPPED ' + e.stack.split('\n').slice(0, 5).join(' | ')); let i = 0; for (const p of pages) await p.shot(`${name}-stopped${i++}`).catch(() => {}); }
  if (errors.length) bad++;
  console.log(`== ${name}: ${bad} bad\n${out.join('\n')}\nerrors: ${errors.length ? errors.slice(0, 8).join('\n  ') : 'none'}`);
  await browser?.quit();
  server.close();
  for (let i = 0; i < 20; i++) { try { rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(100); } }
  process.exit(bad ? 1 : 0);
}

async function start(dir, port, size, errors) {
  const b = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir + '/prof', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--disable-component-update', '--disable-sync', '--password-store=basic', '--window-size=' + size, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  const url = await new Promise((ok, no) => { let s = ''; b.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) ok(m[0]); }); setTimeout(() => no(new Error('no browser ' + s)), 20000).unref(); });
  const ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  let n = 0; const wait = new Map(), seen = new Map();
  const raw = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; wait.set(id, r); setTimeout(() => wait.delete(id) && r({ error: 'no answer in 40 s' }), 40000).unref(); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data), p = d.params;
    if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); }
    else if (d.method === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push('console: ' + p.args.map((a) => a.description || a.value).join(' '));
    else if (d.method === 'Page.javascriptDialogOpening') { errors.push('dialog: ' + p.type); raw('Page.handleJavaScriptDialog', { accept: true }, d.sessionId); }
    else if (d.method === 'Log.entryAdded' && p.entry.level === 'error') errors.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
    for (const f of seen.get(d.method) || []) f(p, d.sessionId);
  };
  await raw('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  return { raw,
    async quit() { ws.close(); try { process.kill(-b.pid); } catch {} await new Promise((r) => (b.exitCode ?? b.signalCode) != null ? r() : b.once('exit', r)); await sleep(200); },
    async window(path = 'sheets/') {
      const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', newWindow: true });
      const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true });
      const c = async (m, p) => { const r = await raw(m, p, sessionId); if (r.error) throw new Error(m + ' ' + JSON.stringify(r.error)); return r.result; };
      for (const d of ['Page', 'Runtime', 'Log', 'DOM']) await c(d + '.enable');
      const js = async (e) => { const r = await c('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(e.slice(0, 200) + ' → ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
      const mouse = (type, x, y, o = {}) => c('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...o });
      const KEYS = { Enter: 13, Escape: 27, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, F2: 113, F4: 115, Backspace: 8, Home: 36, End: 35, PageUp: 33, PageDown: 34, ' ': 32, ';': 186, '=': 187, '-': 189, ':': 186 };
      const t = { c, js, mouse, sessionId,
        on: (method, f) => seen.set(method, [...(seen.get(method) || []), (p, s) => s === sessionId && f(p)]),
        load: async (p = path) => { await c('Page.navigate', { url: p.includes('://') ? p : `http://127.0.0.1:${port}/${p}` }); for (let i = 0; i < 200; i++) { await sleep(50); if (await js(`document.readyState==='complete'`).catch(() => false)) break; } await sleep(250); },
        // Pictures are drawn over and not kept unless somebody asked for them.
        shot: async (f) => { const p = (await c('Page.captureScreenshot', { format: 'png' })).data; if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); writeFileSync(`${SHOTS}/${f}.png`, Buffer.from(p, 'base64')); } return p; },
        dark: (on) => c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] }),
        size: (width, height, mobile = false) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }),
        pos: (q) => js(`(()=>{const e=${q.startsWith('(') ? q : `document.querySelector(${JSON.stringify(q)})`};if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`),
        click: async (q, o = {}) => { const p = Array.isArray(q) ? q : await t.pos(q); if (!p) throw new Error('not there: ' + q); await mouse('mouseMoved', ...p, { button: 'none', modifiers: o.modifiers }); for (let i = 1; i <= (o.times || 1); i++) { await mouse('mousePressed', ...p, { ...o, clickCount: i }); await mouse('mouseReleased', ...p, { ...o, clickCount: i }); } await sleep(o.wait ?? 60); },
        drag: async (a, b, o = {}) => { const p = Array.isArray(a) ? a : await t.pos(a), q = Array.isArray(b) ? b : await t.pos(b); await mouse('mouseMoved', ...p, { button: 'none' }); await mouse('mousePressed', ...p); for (let i = 1; i <= 10; i++) { await mouse('mouseMoved', p[0] + (q[0] - p[0]) * i / 10, p[1] + (q[1] - p[1]) * i / 10, { buttons: 1 }); await sleep(12); } if (o.mid) await o.mid(); await mouse('mouseReleased', ...q); await sleep(80); },
        // 1 Alt, 2 Ctrl, 4 Meta, 8 Shift
        key: async (key, mod = 0) => { const code = KEYS[key] || (/^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0), text = key.length === 1 && !(mod & 7) ? { text: key } : key === 'Enter' && !(mod & 7) ? { text: '\r' } : {}; await c('Input.dispatchKeyEvent', { type: text.text ? 'keyDown' : 'rawKeyDown', key, code: /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : key.length > 1 ? key : '', windowsVirtualKeyCode: code, modifiers: mod, ...text }); await c('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code, modifiers: mod }); await sleep(12); },
        keys: async (s) => { for (const k of s) await t.key(k); },
        type: (text) => c('Input.insertText', { text }),
      };
      await t.load();
      return t;
    } };
}
/** The open sheet in a window: where cells are, what they hold, and ways to paste without the real clipboard. */
export function cells(p, V = 'page.now.program.sheet.view') {
  const rc = (n) => { const m = /^([A-Z]+)(\d+)$/.exec(n); return `${m[2] - 1},Sheets.colIndex('${m[1]}')`; };
  const t = { V,
    at: (n, dx = 0.5, dy = 0.5) => p.js(`(()=>{const v=${V},b=v.grid.box(v.whole(${rc(n)})),o=v.grid.el.getBoundingClientRect();return [o.left+b.x+b.w*${dx},o.top+b.y+b.h*${dy}]})()`),
    head: (n) => p.js(`(()=>{const v=${V},g=v.grid,o=g.el.getBoundingClientRect(),n='${n}';return /\\d/.test(n)?[o.left+12,o.top+g.rowY(n-1)+g.sheet.R.sizeAt(n-1)/2]:[o.left+g.colX(Sheets.colIndex(n))+g.sheet.C.sizeAt(Sheets.colIndex(n))/2,o.top+12]})()`),
    go: async (n, o) => { await p.js(`${V}.grid.see(${rc(n)})`); await sleep(40); await p.click(await t.at(n), o); },
    val: (n) => p.js(`(()=>{const v=${V};v.book.run();const x=v.book.read(v.sheet,${rc(n)});return Sheets.isErr(x)?x.code:x})()`),
    vals: async (l) => { const out = []; for (const n of l.split(' ')) out.push(await t.val(n)); return out; },
    text: (n) => p.js(`(()=>{const v=${V},x=v.sheet.cell(${rc(n)});return x&&x.f?v.book.formulaText(x):null})()`),
    look: (n) => p.js(`Sheets.styleOf(${V}.sheet.styleId(${rc(n)}))`),
    sel: () => p.js(`(()=>{const v=${V};return Sheets.cellName(v.at.r,v.at.c)+' '+v.ranges.map(Sheets.areaName).join(',')})()`),
    put: async (n, l) => { await t.go(n); for (const [i, x] of l.entries()) { if (i) await p.key('Enter'); await p.type(x); } await p.key('Enter'); await sleep(30); },
    paste: (html, text) => p.js(`(()=>{const d=new DataTransfer();${html === null ? '' : `d.setData('text/html',${JSON.stringify(html)});`}d.setData('text/plain',${JSON.stringify(text)});document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`),
    copy: (cut) => p.js(`(()=>{const d=new DataTransfer();document.activeElement.dispatchEvent(new ClipboardEvent('${cut ? 'cut' : 'copy'}',{clipboardData:d,bubbles:true,cancelable:true}));return window.got=[d.getData('text/html'),d.getData('text/plain')]})()`),
    menu: async (text) => { const q = `[...document.querySelectorAll('.als-menu button')].find((b)=>b.textContent.startsWith(${JSON.stringify(text)}))`; const at = await p.pos(`(${q})`); if (!at) throw new Error(`no ${text} in the menu: ` + await p.js(`[...document.querySelectorAll('.als-menu button')].map((b)=>b.textContent).join()`)); await p.click(at); },
    button: (label) => p.click(`((n)=>{const l=[...document.querySelectorAll('button')],t=(b)=>b.getAttribute('aria-label')||b.textContent;return l.find((b)=>t(b)===n)||l.find((b)=>t(b).startsWith(n))})(${JSON.stringify(label)})`),
    fresh: async (bytes = 'Sheets.blank()') => { await p.js(`page.show(${bytes},'Test')`); await sleep(120); },
  };
  return t;
}
