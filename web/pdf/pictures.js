// From a picture in the file to one that can be drawn. A large one is made smaller while it is read, as many scans have more
// dots than any screen.
'use strict';

(() => {
const { MOST, Trouble, Stream, isName, GRAY, RGB, CMYK } = Pdf;

function canvas(w, h) {
  w = Math.max(1, w); h = Math.max(1, h);
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
const context = (c, more) => c.getContext('2d', more);
const onto = (w, h, rgba) => { const c = canvas(w, h), x = context(c); x.putImageData(new ImageData(rgba, w, h), 0, 0); return c; };

/** One row of numbers out of the bits. */
function rower(b, w, n, bits) {
  const long = w * n * bits + 7 >> 3, count = w * n, row = new Uint16Array(count);
  return (y) => {
    let o = y * long;
    if (bits === 8) for (let i = 0; i < count; i++) row[i] = b[o + i] || 0;
    else if (bits === 16) for (let i = 0; i < count; i++) row[i] = b[o + 2 * i] || 0; // the lower half can't be seen
    else { const m = (1 << bits) - 1; for (let i = 0, s = 8 - bits; i < count; i++) { row[i] = (b[o] || 0) >> s & m; if ((s -= bits) < 0) { s = 8 - bits; o++; } } }
    return row;
  };
}

/** Numbers to colours, made smaller by whole steps. */
function* paint(b, w, h, n, bits, space, decode, kx, ky, key) {
  const W = Math.ceil(w / kx), H = Math.ceil(h / ky), out = new Uint8ClampedArray(W * H * 4), next = rower(b, w, n, bits), max = bits === 16 ? 255 : (1 << bits) - 1;
  const lo = [], step = [], usual = space.decode;
  let plain = true;
  for (let i = 0; i < n; i++) { const a = decode?.[2 * i] ?? usual?.[2 * i] ?? 0, z = decode?.[2 * i + 1] ?? usual?.[2 * i + 1] ?? (space.indexed ? (1 << bits) - 1 : 1); lo[i] = a; step[i] = (z - a) / max; if (a !== 0 || z !== 1) plain = false; }
  const c = new Array(n), R = new Float64Array(W), G = new Float64Array(W), B = new Float64Array(W), A = new Float64Array(W), C = new Uint32Array(W);
  const one = n === 1 ? Int32Array.from({ length: max + 1 }, (_, v) => space.rgb([lo[0] + v * step[0]])) : null, direct = space === RGB && plain && bits >= 8;
  const kept = new Map();
  for (let y = 0; y < H; y++) {
    R.fill(0); G.fill(0); B.fill(0); A.fill(0); C.fill(0);
    for (let q = 0; q < ky && y * ky + q < h; q++) {
      const row = next(y * ky + q);
      let last = -1, rgb = 0;
      for (let x = 0, i = 0; x < w; x++, i += n) {
        const t = kx === 1 ? x : (x / kx) | 0;
        C[t]++;
        if (key) { let in_ = true; for (let k = 0; k < n; k++) if (row[i + k] < key[2 * k] || row[i + k] > key[2 * k + 1]) { in_ = false; break; } if (in_) continue; }
        A[t]++;
        if (direct) { R[t] += row[i]; G[t] += row[i + 1]; B[t] += row[i + 2]; continue; }
        if (one) rgb = one[row[i]];
        else {
          const id = n === 3 ? row[i] << 16 | row[i + 1] << 8 | row[i + 2] : n === 4 ? (row[i] << 24 | row[i + 1] << 16 | row[i + 2] << 8 | row[i + 3]) >>> 0 : -2;
          if (id !== last) {
            const had = id >= 0 ? kept.get(id) : undefined;
            if (had !== undefined) rgb = had; else { for (let k = 0; k < n; k++) c[k] = lo[k] + row[i + k] * step[k]; rgb = space.rgb(c); if (id >= 0) { if (kept.size > 200000) kept.clear(); kept.set(id, rgb); } }
            last = id;
          }
        }
        R[t] += rgb >> 16; G[t] += rgb >> 8 & 255; B[t] += rgb & 255;
      }
    }
    for (let x = 0, o = y * W * 4; x < W; x++, o += 4) { const a = A[x] || 1; out[o] = R[x] / a; out[o + 1] = G[x] / a; out[o + 2] = B[x] / a; out[o + 3] = 255 * A[x] / (C[x] || 1); }
    if (!(y & 15)) yield null;
  }
  return { w: W, h: H, rgba: out };
}
/** How much of each spot is painted, for pictures of one bit that work like a stencil, and for pictures that say how much is seen. */
function* cover(b, w, h, bits, from, to, kx, ky) {
  const W = Math.ceil(w / kx), H = Math.ceil(h / ky), out = new Uint8ClampedArray(W * H), next = rower(b, w, 1, bits), max = bits === 16 ? 255 : (1 << bits) - 1, S = new Float64Array(W), C = new Uint32Array(W);
  for (let y = 0; y < H; y++) {
    S.fill(0); C.fill(0);
    for (let q = 0; q < ky && y * ky + q < h; q++) { const row = next(y * ky + q); if (kx === 1) for (let x = 0; x < w; x++) { S[x] += row[x]; C[x]++; } else for (let x = 0, t = 0, k = 0; x < w; x++) { S[t] += row[x]; C[t]++; if (++k === kx) { k = 0; t++; } } }
    for (let x = 0; x < W; x++) out[y * W + x] = 255 * (from + S[x] / (C[x] || 1) / max * (to - from));
    if (!(y & 15)) yield null;
  }
  return { w: W, h: H, a: out };
}

const steps = (w, h, dw, dh) => [Math.max(1, Math.min(w, Math.floor(w / Math.max(1, dw)))), Math.max(1, Math.min(h, Math.floor(h / Math.max(1, dh))))];

/** The numbers of a picture: { b, w, h, n, bits, space, decode }, or { blob } for the browser. */
function open(s, run, mask) {
  const d = s.dict, u = Pdf.unpack(s), w = d.num('Width'), h = d.num('Height');
  let bits = mask ? 1 : d.num('BitsPerComponent', 8);
  const cs = d.raw('ColorSpace'), doc = run.doc, l = d.list('Decode'), decode = l && l.every((v) => typeof v === 'number') ? l : null;
  if (u.left === 'DCTDecode') {
    const j = Pdf.jpegLook(u.bytes);
    if (!j || j.w * j.h > MOST.pixels) throw new Trouble('A picture on this page is damaged.', 'picture');
    let space = cs != null ? Pdf.space(cs, doc, run.res) : j.n === 1 ? GRAY : j.n === 4 ? CMYK : RGB;
    if (space.n !== j.n) space = j.n === 1 ? GRAY : j.n === 4 ? CMYK : RGB;
    const usual = !decode || decode.every((v, i) => v === (i & 1));
    if (usual && (space === GRAY || space === RGB) && j.kind !== 0xc3 && j.bits === 8 && !Array.isArray(d.get('Mask'))) return { blob: u.bytes, w: j.w, h: j.h, space };
    const t = u.with?.get('ColorTransform'), p = Pdf.jpeg(u.bytes, typeof t === 'number' ? !!t : null);
    return { b: p.data, w: p.w, h: p.h, n: p.n, bits: 8, space, decode };
  }
  if (u.left) throw new Trouble(u.left === 'JPXDecode' ? 'A picture on this page is in JPEG 2000, which this program can’t show.' : u.left === 'JBIG2Decode' ? 'A picture on this page is in JBIG2, which this program can’t show.' : 'A picture on this page is packed in a way that this program doesn’t know.', 'picture');
  if (!(w > 0 && h > 0) || w * h > MOST.pixels) throw new Trouble('A picture on this page is too large.', 'picture');
  const space = mask ? GRAY : cs != null ? Pdf.space(cs, doc, run.res) : GRAY;
  if (/^(CCITTFax|JBIG2)Decode$|^CCF$/.test(Pdf.nameOf([].concat(d.get('Filter')).at(-1)) || '')) bits = 1;
  if (![1, 2, 4, 8, 16].includes(bits)) bits = 8;
  return { b: u.bytes, w, h, n: space.n || 1, bits, space, decode };
}

async function browser(o, dw, dh) {
  const b = Pdf.jpegBare(o.blob), [kx, ky] = steps(o.w, o.h, dw, dh), k = Math.min(kx, ky);
  const more = k > 1 ? { resizeWidth: Math.ceil(o.w / k), resizeHeight: Math.ceil(o.h / k), resizeQuality: 'medium' } : {};
  return createImageBitmap(new Blob([b], { type: 'image/jpeg' }), more);
}

/** A picture as { source, w, h }, for a place that is dw times dh dots large. With `ink` it is a stencil for that colour. */
function* picture(s, run, dw, dh, ink) {
  const d = s.dict, stencil = d.get('ImageMask') === true;
  if (stencil) {
    const o = open(s, run, true), [kx, ky] = steps(o.w, o.h, dw, dh), inv = o.decode?.[0] === 1, c = yield* cover(o.b, o.w, o.h, 1, inv ? 0 : 1, inv ? 1 : 0, kx, ky);
    const px = new Uint8ClampedArray(c.w * c.h * 4), r = ink >> 16, g = ink >> 8 & 255, b = ink & 255;
    for (let i = 0, k = 0; i < c.a.length; i++, k += 4) { px[k] = r; px[k + 1] = g; px[k + 2] = b; px[k + 3] = c.a[i]; }
    return { source: onto(c.w, c.h, px), w: c.w, h: c.h, full: [o.w, o.h] };
  }
  const o = open(s, run, false), soft = d.get('SMask'), hard = d.get('Mask'), key = Array.isArray(hard) && hard.length >= 2 * (o.n || 1) ? hard.map((v) => run.doc.get(v)) : null, [kx, ky] = steps(o.w, o.h, dw, dh);
  let pic;
  if (o.blob) {
    const p = browser(o, dw, dh);
    let bmp = null;
    try { yield p.then((v) => { bmp = v; }, () => {}); } catch {}
    if (!bmp) { const j = Pdf.jpeg(o.blob), q = yield* paint(j.data, j.w, j.h, j.n, 8, o.space.n === j.n ? o.space : j.n === 1 ? GRAY : RGB, null, kx, ky); bmp = onto(q.w, q.h, q.rgba); } // damaged, but perhaps not wholly
    pic = { source: bmp, w: bmp.width, h: bmp.height };
  } else {
    const q = yield* paint(o.b, o.w, o.h, o.n, o.bits, o.space, o.decode, kx, ky, key);
    pic = { source: onto(q.w, q.h, q.rgba), w: q.w, h: q.h };
  }
  pic.full = [o.w, o.h];
  const m = soft instanceof Stream ? soft : hard instanceof Stream ? hard : null;
  if (m) {
    let a = null;
    try {
      const q = open(m, run, m !== soft), [mx, my] = steps(q.w, q.h, dw, dh);
      if (q.blob) { let bmp = null; yield browser(q, dw, dh).then((v) => { bmp = v; }, () => {}); if (bmp) { const c = canvas(bmp.width, bmp.height), x = context(c, { willReadFrequently: true }); x.drawImage(bmp, 0, 0); const px = x.getImageData(0, 0, c.width, c.height).data; a = { w: c.width, h: c.height, a: new Uint8ClampedArray(c.width * c.height) }; for (let i = 0; i < a.a.length; i++) a.a[i] = px[4 * i]; } } else { const from = q.decode?.[0] ?? 0, to = q.decode?.[1] ?? 1; a = yield* cover(q.b, q.w, q.h, q.bits, m === soft ? from : 1 - from, m === soft ? to : 1 - to, mx, my); }
    } catch (e) { if (!(e instanceof Trouble)) throw e; }
    if (a) {
      const w = Math.max(pic.w, a.w), h = Math.max(pic.h, a.h), c = canvas(w, h), x = context(c), px = new Uint8ClampedArray(a.w * a.h * 4);
      for (let i = 0; i < a.a.length; i++) px[4 * i + 3] = a.a[i];
      x.imageSmoothingQuality = 'high';
      x.drawImage(pic.source, 0, 0, w, h);
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(onto(a.w, a.h, px), 0, 0, w, h);
      pic.source.close?.();
      pic = { source: c, w, h, full: pic.full };
    }
  }
  return pic;
}
Object.assign(Pdf, { picture, openPicture: open, canvas, context });
})();
