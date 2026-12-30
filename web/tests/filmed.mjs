// A camera that isn't there. It takes a QR code, puts it on a page or a screen, looks at it from somewhere, and does to the picture what
// cheap cameras do: blur, noise, uneven light, reflections, the stripes of a filmed screen, JPEG. The same seed gives the same picture.
export function random(seed) {
  let s = Math.imul(seed + 77, 2654435761) >>> 0;
  const r = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 2 ** 32);
  return Object.assign(r, { in: (a, b) => a + (b - a) * r(), int: (a, b) => Math.floor(a + (b - a + 1) * r()), bell: () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()) });
}
const clip = (x) => (x < 0 ? 0 : x > 255 ? 255 : x);

/** `cell` is how many points of the picture a cell of the code has in the middle. Angles are in degrees. */
export function film(code, o = {}) {
  const { w = 1280, h = 720, cell = 7, turn = 0, tilt = 0, side = 0, x: mx = 0, y: my = 0, dark = 35, light = 215, swap = false, blur = 0.6, shake = 0, noise = 3, uneven = 0, glare = 0, screen = 0, bands = 0, jpeg = 0, lens = 0, seed = 1 } = o;
  const r = random(seed), n = code.length, rad = Math.PI / 180, F = w, far = F / cell, out = new Float32Array(w * h);
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(turn * rad), Math.sin(turn * rad), Math.cos(tilt * rad), Math.sin(tilt * rad), Math.cos(side * rad), Math.sin(side * rad)];
  // The two directions of the code in space, first turned, then leaned back, then to the side
  const lean = (a, b, c) => { const y = b * cb - c * sb, z = b * sb + c * cb; return [a * cc + z * sc, y, -a * sc + z * cc]; };
  const U = lean(ca, sa, 0), V = lean(-sa, ca, 0), T = [(mx * far) / F, (my * far) / F, far];
  // From a point back to the code: T + a U + b V = k (X, Y, F), solved for a and b
  const c = cross(U, V), tc = dot(T, c), tu = dot(T, U), tv = dot(T, V), Z = new Float64Array(3);
  const back = (X, Y) => { const p = X / F, q = Y / F, k = tc / (p * c[0] + q * c[1] + c[2]); Z[0] = k * (p * U[0] + q * U[1] + U[2]) - tu; Z[1] = k * (p * V[0] + q * V[1] + V[2]) - tv; Z[2] = k; };
  // What is around the code: lines of text, boxes and pictures, painted once
  const PW = 600, PH = 400, around = new Float32Array(PW * PH).fill(light * 0.8), pitch = r.in(4, 7), on = swap ? light : dark, rest = swap ? dark : light;
  for (let i = 0; i < 26; i++) { const X = r.int(0, PW), Y = r.int(0, PH), W = r.int(2, 90), H = r.int(1, 12), l = r.in(0.1, 1.1) * light; for (let y = Y; y < Math.min(PH, Y + H); y++) for (let x = X; x < Math.min(PW, X + W); x++) around[y * PW + x] = l * ((((x * 0.34 * n) / 20) * 7919 + Y) % 5 > 1 ? 1 : 0.7); }
  const ink = (a, b) => {
    const x = Math.floor(a + n / 2), y = Math.floor(b + n / 2); let l;
    if (x >= -4 && y >= -4 && x < n + 4 && y < n + 4) l = x >= 0 && y >= 0 && x < n && y < n && code[y][x] ? on : rest;
    else { const X = ((a / n) * 100 + 300) | 0, Y = ((b / n) * 100 + 200) | 0; l = X >= 0 && Y >= 0 && X < PW && Y < PH ? around[Y * PW + X] : light * 0.6; }
    // The points of a screen with the dark lines between them
    if (screen) l *= 1 - screen * (0.5 + 0.25 * Math.cos(2 * Math.PI * a * pitch) + 0.25 * Math.cos(2 * Math.PI * b * pitch));
    return l;
  };
  const S = 3;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    let s = 0;
    for (let k = 0; k < S * S; k++) {
      const j = (k + 4) % 9; let X = x - w / 2 + ((j % S) + 0.5) / S, Y = y - h / 2 + (((j / S) | 0) + 0.5) / S;
      if (lens) { const q = 1 + (lens * (X * X + Y * Y)) / (F * F); X *= q; Y *= q; }
      back(X, Y); s += Z[2] > 0 ? ink(Z[0], Z[1]) : 90;
      // Away from the code one look is enough.
      if (k === 0 && Math.max(Math.abs(Z[0]), Math.abs(Z[1])) > n / 2 + 6) { s *= 9; break; }
    }
    out[i] = s / (S * S);
  }
  let g = blur ? soft(out, w, h, blur) : out;
  if (shake) g = smear(g, w, h, shake, r.in(0, Math.PI));
  const dir = r.in(0, 2 * Math.PI), spots = Array.from({ length: glare ? 2 : 0 }, () => [w / 2 + mx + r.in(-0.45, 0.45) * n * cell, h / 2 + my + r.in(-0.45, 0.45) * n * cell, n * cell * r.in(0.1, 0.18), r.in(0.4, 1)]), phase = r.in(0, 7), res = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    let l = g[i];
    if (uneven) l *= 1 - uneven * (0.5 + 0.5 * Math.sin(((x - w / 2) * Math.cos(dir) + (y - h / 2) * Math.sin(dir)) / (h * 0.32)));
    if (bands) l *= 1 - bands * (0.5 + 0.5 * Math.sin(y / (h * 0.05) + phase));
    for (const [a, b, c, f] of spots) { const d = Math.hypot(x - a, (y - b) / f) / c; if (d < 3) l += glare * 255 * Math.exp(-d * d * d); }
    res[i] = clip(Math.round(l + (noise ? noise * r.bell() : 0)));
  }
  return jpeg ? squeeze(res, w, h, jpeg) : res;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function soft(g, w, h, s) {
  const r = Math.ceil(s * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), sum = k.reduce((a, b) => a + b), a = new Float32Array(w * h), b = new Float32Array(w * h);
  const row = new Float32Array(w + 2 * r);
  for (let y = 0; y < h; y++) { row.fill(g[y * w], 0, r); row.set(g.subarray(y * w, y * w + w), r); row.fill(g[y * w + w - 1], w + r); for (let x = 0; x < w; x++) { let v = 0; for (let i = 0; i <= 2 * r; i++) v += k[i] * row[x + i]; a[y * w + x] = v / sum; } }
  for (let y = 0; y < h; y++) for (let i = -r; i <= r; i++) { const f = k[i + r] / sum, o = Math.max(0, Math.min(h - 1, y + i)) * w; for (let x = 0; x < w; x++) b[y * w + x] += f * a[o + x]; }
  return b;
}
function smear(g, w, h, long, way) {
  const out = new Float32Array(w * h), n = Math.ceil(long) * 2, at = Array.from({ length: n + 1 }, (_, i) => [Math.round(Math.cos(way) * long * (i / n - 0.5)), Math.round(Math.sin(way) * long * (i / n - 0.5))]);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let s = 0; for (const [a, b] of at) s += g[Math.max(0, Math.min(h - 1, y + b)) * w + Math.max(0, Math.min(w - 1, x + a))]; out[i] = s / at.length; }
  return out;
}
/** What JPEG does to the gray part of a picture, at a quality from 1 to 100. */
const TABLE = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos((((i & 7) * 2 + 1) * (i >> 3) * Math.PI) / 16) * (i >> 3 ? 0.5 : Math.SQRT1_2 / 2));
export function squeeze(g, w, h, quality) {
  const f = quality < 50 ? 5000 / quality : 200 - 2 * quality, q = TABLE.map((t) => Math.max(1, Math.floor((t * f + 50) / 100))), out = g.slice(), a = new Float32Array(64), b = new Float32Array(64);
  const turn = (from, to, back) => { for (let i = 0; i < 8; i++) for (let k = 0; k < 8; k++) { let s = 0; for (let j = 0; j < 8; j++) s += from[i * 8 + j] * (back ? COS[j * 8 + k] : COS[k * 8 + j]); to[k * 8 + i] = s; } };
  for (let y = 0; y + 8 <= h; y += 8) for (let x = 0; x + 8 <= w; x += 8) {
    for (let i = 0; i < 64; i++) a[i] = g[(y + (i >> 3)) * w + x + (i & 7)] - 128;
    turn(a, b); turn(b, a);
    for (let i = 0; i < 64; i++) a[i] = Math.round(a[i] / q[i]) * q[i];
    turn(a, b, true); turn(b, a, true);
    for (let i = 0; i < 64; i++) out[(y + (i >> 3)) * w + x + (i & 7)] = clip(Math.round(a[i] + 128));
  }
  return out;
}

/** The kinds of damage, each as what a number gives for the camera. `size` is the smallest and the largest version, and `full` fills it. */
export const KINDS = {
  'straight, in good light': (r) => ({}),
  'turned by any angle': (r) => ({ turn: r.in(0, 360) }),
  'leaning by 30 degrees': (r) => ({ turn: r.in(-20, 20), tilt: 30, side: r.in(-10, 10) }),
  'leaning by 45 degrees, turned': (r) => ({ turn: r.in(0, 360), tilt: r() < 0.5 ? 45 : -45, side: r.in(-8, 8) }),
  'leaning by 60 degrees': (r) => ({ turn: r.in(-15, 15), side: r() < 0.5 ? 60 : -60, cell: 8 }),
  'leaning both ways': (r) => ({ turn: r.in(0, 360), tilt: r.in(25, 40), side: r.in(25, 40) }),
  'dim, a tenth of the light': (r) => ({ turn: r.in(-10, 10), dark: 12, light: 32, noise: 2.5 }),
  'little contrast': (r) => ({ turn: r.in(-10, 10), dark: 105, light: 145, noise: 4 }),
  'blurred, a third of a cell': (r) => ({ turn: r.in(-10, 10), blur: 2.3 }),
  'blurred, half a cell': (r) => ({ turn: r.in(-10, 10), blur: 3.5 }),
  'blurred, 0.6 of a cell': (r) => ({ turn: r.in(-10, 10), blur: 4.2 }),
  'moved, one cell': (r) => ({ turn: r.in(-10, 10), shake: 7 }),
  'noise': (r) => ({ turn: r.in(-10, 10), noise: 25 }),
  'much noise': (r) => ({ turn: r.in(-10, 10), noise: 50 }),
  'uneven light': (r) => ({ turn: r.in(-10, 10), uneven: 0.8 }),
  'glare in two spots': (r) => ({ turn: r.in(-10, 10), glare: 0.9 }),
  'light on dark': (r) => ({ turn: r.in(0, 360), swap: true, tilt: r.in(-20, 20) }),
  'a filmed screen': (r) => ({ turn: r.in(-8, 8), tilt: r.in(-15, 15), side: r.in(-15, 15), screen: 0.6, bands: 0.25, noise: 6, blur: 0.8 }),
  'a filmed screen, bad webcam': (r) => ({ turn: r.in(-10, 10), tilt: r.in(-20, 20), side: r.in(-20, 20), screen: 0.8, bands: 0.4, noise: 10, blur: 2, uneven: 0.4, jpeg: 40, lens: 0.12 }),
  'JPEG at quality 15': (r) => ({ turn: r.in(-10, 10), jpeg: 15 }),
  'bent by the lens': (r) => ({ turn: r.in(0, 360), lens: 0.35, x: r.in(-150, 150) }),
  '640x480, 3 points a cell': (r) => ({ w: 640, h: 480, cell: 3, turn: r.in(-10, 10), blur: 0.7, noise: 6 }),
  '640x480, 2 points a cell': (r) => ({ w: 640, h: 480, cell: 2, turn: r.in(-10, 10), blur: 0.6, noise: 4 }),
  '320x240, 2.5 points a cell': (r) => ({ w: 320, h: 240, cell: 2.5, turn: r.in(-10, 10), blur: 0.6, noise: 4, size: [2, 12] }),
  'large, versions 18 to 25': (r) => ({ size: [18, 25], cell: 5, turn: r.in(-8, 8), tilt: r.in(-15, 15), side: r.in(-15, 15) }),
  'large, on a filmed screen': (r) => ({ size: [18, 25], cell: 5, turn: r.in(-5, 5), tilt: r.in(-12, 12), side: r.in(-12, 12), screen: 0.6, bands: 0.2, noise: 6, blur: 1.2, jpeg: 60, lens: 0.05 }),
  'the second code of a device': (r) => ({ size: [8, 8], level: 'L', full: true, turn: r.in(-20, 20), tilt: r.in(-20, 20), side: r.in(-15, 15), screen: 0.3, noise: 5, blur: 0.8 }),
  'small and near, versions 1 to 3': (r) => ({ size: [1, 3], cell: r.in(12, 20), turn: r.in(0, 360), tilt: r.in(-30, 30), side: r.in(-30, 30) }),
};
/** One picture of a kind: { gray, w, h, bytes, code }. */
export function take(Scan, kind, i) {
  const r = random(i * 7919 + kind.length * 131), o = { ...KINDS[kind](r), seed: i * 31 + 5 }, [a, b] = o.size || [3, 14], version = r.int(a, b), level = o.level || 'LMQH'[r.int(0, version > 17 ? 1 : 3)];
  const bytes = Uint8Array.from({ length: o.full ? Scan.parts.holds(version, level) - 2 : Math.floor(Scan.parts.holds(version, level) * r.in(0.8, 0.97)) - 3 }, () => r.int(33, 126)); // letters and signs, as OpenCV gives other bytes changed
  const code = Scan.make(bytes, { level, version }), w = o.w || 1280, h = o.h || 720, most = (Math.min(w, h) * 0.98) / (code.length + 4);
  o.cell = Math.min(o.cell || 7, o.turn % 90 > 12 || o.turn % 90 < -12 ? most * 0.78 : most);
  return { gray: film(code, o), w, h, bytes, code, version, level, o };
}
