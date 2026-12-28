// Editing a picture: what is cut out of it, how it is turned, and its light and colours. The same code makes the small picture that
// somebody looks at while they edit and the large one that is saved. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos;
const PLAIN = Object.freeze({ turn: 0, flip: 0, angle: 0, crop: null, light: 0, contrast: 0, shadows: 0, colour: 0, warmth: 0, fade: 0, look: '' });
const SLIDERS = [['light', 'Light'], ['contrast', 'Contrast'], ['shadows', 'Shadows'], ['colour', 'Colour'], ['warmth', 'Warmth']];
/** Each look is a setting of the sliders, which can still be moved. */
const LOOKS = [['', 'None', {}], ['clear', 'Clear', { light: 8, contrast: 22, shadows: 14, colour: 14 }], ['warm', 'Warm', { light: 6, contrast: 8, colour: 8, warmth: 34 }], ['cool', 'Cool', { contrast: 12, colour: -8, warmth: -30 }], ['soft', 'Soft', { light: 12, contrast: -22, shadows: 24, colour: -10, fade: 18 }], ['faded', 'Faded', { contrast: -10, colour: -34, warmth: 14, fade: 42 }], ['grey', 'Grey', { colour: -100, contrast: 6 }], ['ink', 'Ink', { colour: -100, contrast: 46, light: -4 }]];
const RATIOS = [['', 'Free'], ['own', 'As it was'], ['1', 'Square'], ['4:3', '4 : 3'], ['3:2', '3 : 2'], ['16:9', '16 : 9'], ['5:4', '5 : 4']];
const COLOURS = ['light', 'contrast', 'shadows', 'colour', 'warmth', 'fade'];

// ---- where things are ---------------------------------------------------------------------------------------------
// The picture is flipped, turned by quarters, and then turned by an angle around its middle. What is cut out is a rectangle that
// stands straight, with its middle and its size as parts of the turned picture without the angle.

const turnedSize = (e, w, h) => (e.turn & 1 ? [h, w] : [w, h]);
/** If a rectangle, in pixels around the middle, has only picture in it. */
function within(x, y, w, h, W, H, angle) {
  const c = Math.cos(-angle), s = Math.sin(-angle), over = 1e-6 * (W + H);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([i, j]) => { const [px, py] = [x + i * w / 2, y + j * h / 2]; return Math.abs(px * c - py * s) <= W / 2 + over && Math.abs(px * s + py * c) <= H / 2 + over; });
}
/** What is really cut out: what somebody chose, made smaller around its middle until there are no empty corners. In pixels, with the middle seen from the middle of the picture. */
function frame(e, w, h) {
  const [W, H] = turnedSize(e, w, h), angle = e.angle * Math.PI / 180, c = e.crop || { x: 0, y: 0, w: 1, h: 1 };
  let [x, y, cw, ch] = [c.x * W, c.y * H, c.w * W, c.h * H];
  if (within(x, y, cw, ch, W, H, angle)) return { x, y, w: cw, h: ch, W, H, angle };
  // The middle may be outside when the angle is large. It moves towards the middle of the picture, and the size gets smaller.
  let least = 0, most = 1;
  while (!within(x, y, 0, 0, W, H, angle)) { x *= 0.9; y *= 0.9; if (Math.abs(x) + Math.abs(y) < 1) { x = y = 0; break; } }
  for (let i = 0; i < 40; i++) { const k = (least + most) / 2; if (within(x, y, cw * k, ch * k, W, H, angle)) least = k; else most = k; }
  return { x, y, w: cw * least, h: ch * least, W, H, angle };
}
const sizeOf = (e, w, h) => { const f = frame(e, w, h); return [Math.max(1, Math.round(f.w)), Math.max(1, Math.round(f.h))]; };
/** Sets up a canvas so that drawing the picture at 0, 0 with its own size gives what was cut out. */
function place(ctx, e, w, h, cw, ch) {
  const f = frame(e, w, h);
  ctx.setTransform(cw / f.w, 0, 0, ch / f.h, 0, 0);
  ctx.translate(f.w / 2 - f.x, f.h / 2 - f.y);
  ctx.rotate(f.angle);
  ctx.rotate(e.turn * Math.PI / 2);
  if (e.flip) ctx.scale(-1, 1);
  ctx.translate(-w / 2, -h / 2);
}
/** The same cut after the picture is turned by a quarter to the right. */
function turnRight(e) { const c = e.crop; return { ...e, turn: (e.turn + 1) & 3, crop: c && { x: -c.y, y: c.x, w: c.h, h: c.w } }; }
function mirror(e) { const c = e.crop; return { ...e, flip: e.flip ? 0 : 1, turn: e.turn & 1 ? (e.turn + 2) & 3 : e.turn, angle: -e.angle || 0, crop: c && { ...c, x: -c.x || 0 } }; }

// ---- light and colours -----------------------------------------------------------------------------------------------------

const isPlainColour = (e) => COLOURS.every((k) => !e[k]);
const isPlain = (e) => isPlainColour(e) && !e.turn && !e.flip && !e.angle && !e.crop;
/** If it is only turned or mirrored, which a JPEG can say without being packed again. */
const onlyTurned = (e) => isPlainColour(e) && !e.angle && !e.crop && (!!e.turn || !!e.flip);
/** For each brightness of red, green and blue, what it becomes. */
function tables(e) {
  const curve = (gain) => {
    const out = new Float32Array(256), power = 2 ** (-e.light / 70), k = e.contrast / 100;
    for (let i = 0; i < 256; i++) {
      let v = Math.min(1, i / 255 * gain);
      v = v ** power;
      v += e.shadows / 100 * 0.55 * v * (1 - v) ** 3 * 2.4;
      if (k > 0) { const s = v * v * (3 - 2 * v), t = s * s * (3 - 2 * s); v += (s * (1 - k * 0.5) + t * k * 0.5 - v) * k; } else if (k < 0) v += (0.5 - v) * -k * 0.6;
      v = e.fade / 100 * 0.16 + v * (1 - e.fade / 100 * 0.2);
      out[i] = Math.max(0, Math.min(255, v * 255));
    }
    return out;
  }, w = e.warmth / 100;
  return [curve(1 + 0.16 * w), curve(1 + 0.015 * w), curve(1 - 0.18 * w)];
}
/** Changes the pixels, four numbers for each, in their place. */
function tint(data, e) {
  if (isPlainColour(e)) return data;
  const [R, G, B] = tables(e), s = e.colour < 0 ? 1 + e.colour / 100 : 1 + e.colour / 100 * 0.9;
  for (let i = 0; i < data.length; i += 4) {
    const r = R[data[i]], g = G[data[i + 1]], b = B[data[i + 2]];
    if (s === 1) { data[i] = r; data[i + 1] = g; data[i + 2] = b; continue; }
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // What is colourful already gets less of it, so that skin and skies don't burst.
    const k = s > 1 ? 1 + (s - 1) * (1 - (Math.max(r, g, b) - Math.min(r, g, b)) / 255 * 0.7) : s;
    data[i] = l + (r - l) * k; data[i + 1] = l + (g - l) * k; data[i + 2] = l + (b - l) * k;
  }
  return data;
}
const look = (e, id) => { const l = LOOKS.find((x) => x[0] === id) || LOOKS[0]; return { ...e, ...Object.fromEntries(COLOURS.map((k) => [k, l[2][k] || 0])), look: l[0] }; };

/** How EXIF calls a picture that was already turned in one way and is turned once more. */
function exifTurn(old, e) {
  const times = ([a, b, c, d], [p, q, r, s]) => [a * p + b * r, a * q + b * s, c * p + d * r, c * q + d * s].map((x) => x + 0);
  // Coordinates go down and to the right, so a quarter to the right sends x to y and y to -x.
  const quarter = [0, -1, 1, 0]; let m = matrix(old || 1);
  if (e.flip) m = times([-1, 0, 0, 1], m);
  for (let i = 0; i < e.turn; i++) m = times(quarter, m);
  for (let n = 1; n <= 8; n++) if (matrix(n).every((x, i) => x === m[i])) return n;
  return 1;
}
/** From where a pixel is stored to where it is shown. */
function matrix(n) { return [[1, 0, 0, 1], [-1, 0, 0, 1], [-1, 0, 0, -1], [1, 0, 0, -1], [0, 1, 1, 0], [0, -1, 1, 0], [0, -1, -1, 0], [0, 1, -1, 0]][n - 1]; }
P.editing = { PLAIN, SLIDERS, LOOKS, RATIOS, COLOURS, turnedSize, within, frame, sizeOf, place, turnRight, mirror, isPlain, isPlainColour, onlyTurned, tint, look, exifTurn };
})();
