// What goes in and out besides the file itself: pictures that become pages, pages that become pictures, and the text.
'use strict';

(() => {
const { Doc, Trouble } = Pdf;

/** Marked text the way somebody wants to paste it: the lines of a paragraph follow each other, and a word that was divided is whole. */
function copyOf(text, from = 0, to = text.s.length) {
  let out = '', last = null;
  for (const l of text.lines) {
    const a = Math.max(from, l.from), z = Math.min(to, l.to);
    if (a >= z) continue;
    const t = text.s.slice(a, z).replace(/\n/g, '').trimEnd();
    if (!t.trim()) continue;
    if (last) {
      const drop = last.off - l.off, size = Math.max(l.size, last.size), on = Math.abs(last.ux - l.ux) < 0.01 && drop > 0.3 * size && drop < 1.55 * size && Math.abs(last.size - l.size) < 0.12 * size && l.x - last.x < 1.2 * size;
      // A line that ends long before the others is the end of a paragraph, and so is one before a point of a list.
      const full = last.end >= Math.max(...text.lines.filter((q) => Math.abs(q.x - last.x) < 3 * size && Math.abs(q.off - last.off) < 8 * size).map((q) => q.end)) - 7 * size;
      if (on && full && !/^\s*([•◦▪–-]|\d{1,3}[.)])\s/.test(t)) out = /\p{Ll}-$/u.test(out) && /^\p{Ll}/u.test(t) ? out.slice(0, -1) : `${out} `; else out += drop > 1.8 * size ? '\n\n' : '\n';
    }
    out += last ? t.trimStart() : t; last = l;
  }
  return out.replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC'));
}

// ---- pictures --------------------------------------------------------------------------------------------------------------------

/** What a JPEG says about itself: { w, h, n, turn }. */
function jpegHead(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const out = { w: 0, h: 0, n: 0, turn: 1 }, v = new DataView(b.buffer, b.byteOffset, b.length);
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m === 0xda) break;
    const long = v.getUint16(i + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { if (m > 0xc2 || b[i + 4] !== 8) return null; out.h = v.getUint16(i + 5); out.w = v.getUint16(i + 7); out.n = b[i + 9]; }
    if (m === 0xe1 && Pdf.raw(b, i + 4, i + 8) === 'Exif') try { const t = i + 10, le = b[t] === 0x49, d = t + v.getUint32(t + 4, le), n = Math.min(100, v.getUint16(d, le)); for (let k = 0; k < n; k++) if (v.getUint16(d + 2 + 12 * k, le) === 0x112) out.turn = v.getUint16(d + 10 + 12 * k, le); } catch { /* it is only a hint */ }
    i += 2 + long;
  }
  return out.w && out.h && [1, 3].includes(out.n) ? out : null;
}
/** Without the place where it was taken, the camera and the like. */
function bare(b) {
  const parts = [b.subarray(0, 2)];
  for (let i = 2; i + 4 < b.length; ) { if (b[i] !== 0xff || b[i + 1] === 0xda) { parts.push(b.subarray(i)); break; } const m = b[i + 1], z = i + 2 + (b[i + 2] << 8 | b[i + 3]); if (![0xe1, 0xed, 0xfe].includes(m)) parts.push(b.subarray(i, z)); i = z; }
  return Pdf.join(parts);
}
/** A picture for the file: a photograph stays the JPEG it is, everything else is read by the browser. */
async function readPicture(bytes, most = 4000) {
  const j = jpegHead(bytes);
  if (j && (j.turn === 1 || !j.turn) && Math.max(j.w, j.h) <= Math.max(most, 5000)) return { jpeg: bare(bytes), w: j.w, h: j.h, n: j.n };
  let im; try { im = await createImageBitmap(new Blob([bytes])); } catch { throw new Trouble('This picture can’t be read.'); }
  const k = Math.min(1, most / Math.max(im.width, im.height)), w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k)), c = Pdf.canvas(w, h), ctx = Pdf.context(c);
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(im, 0, 0, w, h); im.close?.();
  const d = ctx.getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3), alpha = new Uint8Array(w * h); let clear = false;
  for (let i = 0, a = 0, o = 0; i < d.length; i += 4) { rgb[o++] = d[i]; rgb[o++] = d[i + 1]; rgb[o++] = d[i + 2]; alpha[a++] = d[i + 3]; if (d[i + 3] < 255) clear = true; }
  if (clear) return { rgb, alpha, w, h, n: 3 };
  if (!j && w * h <= 3e6) return { rgb, w, h, n: 3 };
  return { jpeg: await Pdf.through(Pdf.jpegWrite(rgb, w, h, 3, 88)), w, h, n: 3 };
}
/** A PDF of pictures, one on each page. */
async function fromPictures(list) {
  const k = new Pdf.Book(Pdf.blank()), pages = [];
  for (const b of list) pages.push(await readPicture(b));
  k.do('', (t) => Pdf.arrange(t, pages.map(() => null), pages.map((p) => Pdf.picturePage(t, p))));
  return Pdf.clean(k.doc);
}
/** Pages as pictures: [{ name, blob }]. */
async function toPictures(bytes, { list = null, dpi = 150, type = 'image/png', name = 'Page', said = () => {}, marks = true } = {}) {
  const e = Pdf.engine(bytes), n = new Doc(bytes).pages.length, out = [];
  try {
    for (const i of list || Array.from({ length: n }, (_, q) => q)) {
      const { picture } = await e.render({ page: i, k: dpi / 72, marks }), c = document.createElement('canvas'); c.width = picture.width; c.height = picture.height; c.getContext('2d').drawImage(picture, 0, 0); picture.close?.();
      const blob = await new Promise((ok) => c.toBlob(ok, type, 0.9)); if (!blob) throw new Trouble('This page is too large for a picture.');
      c.width = 0; out.push({ name: `${name} ${String(i + 1).padStart(String(n).length, '0')}.${type === 'image/png' ? 'png' : 'jpg'}`, blob }); said(out.length);
    }
  } finally { e.close(); }
  return out;
}

// ---- for Drive ---------------------------------------------------------------------------------------------------------------------

/** The words of all pages, resting in between so that nothing waits for a long book. */
async function text(bytes, breaks = '\n\n') {
  let doc; try { doc = new Doc(bytes); } catch (e) { if (e instanceof Trouble) return ''; throw e; }
  const out = [];
  for (const p of doc.pages.slice(0, 20000)) { try { out.push(copyOf(await Pdf.through(Pdf.textSteps(doc, p, 2000)))); } catch (e) { if (!(e instanceof Trouble)) throw e; } }
  // What was written into the fields and next to the text counts too.
  for (const f of Pdf.fields(doc)) if ((f.kind === 'text' && !f.secret) || f.kind === 'choice' || f.kind === 'list') { const v = [].concat(f.value).join(', '); if (v) out.push(v); }
  doc.pages.forEach((_, i) => { for (const m of Pdf.marksOf(doc, i)) for (const x of [m, ...(m.replies || [])]) if (x.text) out.push(x.text); });
  return out.filter(Boolean).join(breaks);
}
function preview(bytes) {
  try {
    const doc = new Doc(bytes), g = Pdf.textSteps(doc, doc.pages[0], 250); let r; do r = g.next(); while (!r.done);
    const l = copyOf(r.value).split(/\n+/).map((s) => s.trim()).filter(Boolean);
    return { title: (l[0] || '').slice(0, 80), paras: l.slice(1, 8).map((s) => s.slice(0, 240)) };
  } catch (e) { return e?.kind === 'locked' || e?.kind === 'sealed' ? { title: '', paras: ['This file has a password.'], locked: true } : { title: '', paras: [] }; }
}
const image = (b) => fromPictures([b]);
Object.assign(Pdf, {
  copyOf, readPicture, fromPictures, toPictures, text, preview,
  imports: { png: image, jpg: image, jpeg: image, webp: image, gif: image, bmp: image },
  exports: {
    txt: async (bytes) => { new Doc(bytes); return new Blob([await text(bytes)], { type: 'text/plain;charset=utf-8' }); },
    zip: async (bytes, name) => { const { zip } = Zip; return zip((await toPictures(bytes, { name })).map((p) => ({ name: p.name, data: p.blob }))); },
  },
});
})();
