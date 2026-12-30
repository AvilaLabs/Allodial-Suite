// Draws pictures smaller and encodes them, for Notes and Photos. It is a worker because on a page `convertToBlob` waits until the browser
// thinks that the page is idle, which can take a second for each picture. The page does the same itself if this can't be had.
'use strict';

/** A picture for a board, as notes/convert.js makes it. Null if it isn't one. */
async function forNotes({ blob, type, side, heavy }) {
  let map;
  try { map = await createImageBitmap(blob); } catch { return null; }
  if (!map.width || !map.height) return null;
  const draw = (to) => {
    const k = Math.min(1, to / Math.max(map.width, map.height)), c = new OffscreenCanvas(Math.max(1, Math.round(map.width * k)), Math.max(1, Math.round(map.height * k))), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(map, 0, 0, c.width, c.height);
    return [c, g];
  };
  const [small, pen] = draw(48), seen = pen.getImageData(0, 0, small.width, small.height).data;
  let clear = false;
  if (type !== 'image/jpeg') for (let i = 3; i < seen.length; i += 4) if (seen[i] < 250) { clear = true; break; }
  const give = async (c, type, quality) => { const b = await c.convertToBlob({ type, quality }); return { type: b.type, bytes: new Uint8Array(await b.arrayBuffer()) }; };
  let best = null;
  try {
    const [c, g] = draw(side);
    if (type !== 'image/jpeg') { best = await give(c, 'image/png'); if (best.bytes.length <= heavy) return best.bytes; }
    if (clear) { const w = await give(c, 'image/webp', 0.85); if (w.type === 'image/webp') return w.bytes; }
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    for (const q of [0.84, 0.74, 0.64]) { best = await give(c, 'image/jpeg', q); if (best.bytes.length <= heavy) break; }
  } finally { map.close(); }
  return best.bytes;
}

/** The small picture of a photo, and its hue, as photos/library.js makes them. */
async function forPhotos({ map, cw, ch, quality }) {
  const canvas = (w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; return [c, x]; };
  const [c, x] = canvas(cw, ch);
  x.drawImage(map, 0, 0, cw, ch);
  map.close();
  const [, u] = canvas(1, 2); u.drawImage(c, 0, 0, 1, 2);
  const px = u.getImageData(0, 0, 1, 2).data, hue = [0, 1, 2, 4, 5, 6].map((i) => Math.round(px[i] / 17).toString(16)).join('');
  return { data: new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer()), hue };
}

onmessage = async ({ data: m }) => {
  try {
    if (m.map) { const out = await forPhotos(m); postMessage({ n: m.n, ...out }, [out.data.buffer]); }
    else { const bytes = await forNotes(m); postMessage({ n: m.n, bytes }, bytes ? [bytes.buffer] : []); }
  } catch { postMessage({ n: m.n, failed: true }); }
};
