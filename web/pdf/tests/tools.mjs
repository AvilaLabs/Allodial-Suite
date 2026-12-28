// What the tests in the browser share: opening a file in the page, and where a place of a page is on the screen.
import { sleep } from './live.mjs';
export async function start(w, path = 'pdf/') {
  const p = await w.window(path);
  await w.until('the page is there', () => p.js('globalThis.page && page.shown.then(() => page.app.ready_)'));
  p.open = async (bytes, name = 'Test', more = '{}') => { await p.js(`page.show(Uint8Array.from(atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))}), (c) => c.charCodeAt(0)), ${JSON.stringify(name)}, ${more}).then(() => true)`); };
  p.calm = () => w.until('drawn', () => p.js("page.app.view.quiet && !page.app.view.job && !!document.querySelector('.alpdf-sheet.drawn')"));
  /** Where a place of a page is on the screen. */
  p.spot = (i, x, y) => p.js(`(() => { const v = page.app.view, s = v.sheets[${i}], r = s.el.getBoundingClientRect(), q = Pdf.put(s.m, ${x}, ${y}); return [r.left + q[0] * v.k, r.top + q[1] * v.k]; })()`);
  p.word = async (i, t, n = 0) => { const b = await p.js(`(() => { const v = page.app.view, t = v.text(${i}), l = Pdf.findIn(t, ${JSON.stringify(t)})[${n}], q = Pdf.quads(t, l[0], l[1])[0]; return [q[0], q[1], q[6], q[7]]; })()`); return { a: await p.spot(i, b[0] + 0.5, (b[1] + b[3]) / 2), z: await p.spot(i, b[2] - 0.2, (b[1] + b[3]) / 2), m: await p.spot(i, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2) }; };
  p.marks = (i = 0) => p.js(`Pdf.marksOf(page.app.book.doc, ${i}).map((m) => ({ kind: m.kind, text: m.text, rect: m.rect.map(Math.round), by: m.by, num: m.num, replies: (m.replies || []).map((r) => r.text), done: !!m.done }))`);
  p.saved = () => p.js('page.app.save().then(() => btoa(Array.from(page.now.file.bytes, (c) => String.fromCharCode(c)).join("")))').then((s) => new Uint8Array(Buffer.from(s, 'base64')));
  p.tool = (k) => p.click(`[data-tool=${k}]`); p.wait = sleep;
  return p;
}
