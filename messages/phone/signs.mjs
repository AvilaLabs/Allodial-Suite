// Writes the drawings of the first start for this app: the signs of web/icons.js, and those of web/keyart.js.   node messages/phone/signs.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const need = createRequire(import.meta.url), APPS = need('../../web/icons.js'), { SITES, WHY } = need('../../web/keyart.js');
const ours = need('../../web/first.js').page('opens', 'Messages', 'phone').body.map((b) => b.why);
const attrs = (all) => Object.fromEntries([...all.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, n, v]) => [n, v]));

/** What a path, a circle or a box is as a path. */
function path(tag, a) {
  if (tag === 'path') return a.d;
  if (tag === 'circle') return `M${a.cx - a.r},${a.cy} a${a.r},${a.r} 0 1 1 ${2 * a.r},0 a${a.r},${a.r} 0 1 1 ${-2 * a.r},0 Z`;
  const [x, y, w, h, r] = [a.x, a.y, a.width, a.height, a.rx ?? 0].map(Number);
  return `M${x + r},${y} h${w - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${h - 2 * r} a${r},${r} 0 0 1 ${-r},${r} h${2 * r - w} a${r},${r} 0 0 1 ${-r},${-r} v${2 * r - h} a${r},${r} 0 0 1 ${r},${-r} Z`;
}
function write(name, size, wide, parts) {
  if (!parts.length) throw new Error(`${name} has no drawing`);
  writeFileSync(new URL(`res/drawable/${name}.xml`, import.meta.url), `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by signs.mjs -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${wide}dp" android:height="${wide}dp" android:viewportWidth="${size}" android:viewportHeight="${size}">
${parts.join('\n')}
</vector>
`);
}
const line = (d, color, a) => `    <path android:strokeColor="${color}" android:strokeWidth="${a['stroke-width'] ?? 2}" android:strokeLineJoin="${a['stroke-linejoin'] ?? 'miter'}" android:strokeLineCap="${a['stroke-linecap'] ?? 'butt'}" android:pathData="${d}" />`;

/** In white, for a color that the app gives them. */
const sign = (svg) => [...svg.matchAll(/<(path|circle)\s([^>]*?)\/>/g)].map(([, tag, all]) => {
  const a = attrs(all);
  return a.fill !== 'none' ? `    <path android:fillColor="#ffffff" android:fillAlpha="${a.opacity ?? 1}" android:pathData="${path(tag, a)}" />` : line(path(tag, a), '#ffffff', a);
});
for (const [k, { svg }] of Object.entries(APPS)) write(`app_${k}`, 28, 28, sign(svg));
for (const s of SITES) if (s) write(`site_${s[0].toLowerCase()}`, 28, 28, sign(s[1]));

/** In two colors, with groups that lie somewhere else. */
for (const [k, svg] of Object.entries(WHY)) {
  if (!ours.includes(k)) continue;
  const out = [], open = [], round = { 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
  for (const [, end, tag, all] of svg.replace(/^<svg[^>]*>|<\/svg>$/g, '').matchAll(/<(\/?)(g|path|circle|rect)\s?([^>]*?)\/?>/g)) {
    if (end) { if (open.pop().moved) out.push('    </group>'); continue; }
    const a = attrs(all);
    if (tag === 'g') {
      const [, x, y, s] = /translate\((\S+) (\S+)\) scale\((\S+)\)/.exec(a.transform ?? '') ?? [];
      if (x) out.push(`    <group android:translateX="${x}" android:translateY="${y}" android:scaleX="${s}" android:scaleY="${s}">`);
      open.push({ moved: !!x, mine: a.class === 'mine', full: a.stroke === 'none' });
      continue;
    }
    const color = a.class === 'mine' || open.some((g) => g.mine) ? '@color/key' : '@color/dim', d = path(tag, a);
    out.push(open.some((g) => g.full) ? `    <path android:fillColor="${color}" android:pathData="${d}" />` : line(d, color, { ...a, ...round }));
  }
  if (open.length) throw new Error(`${k} has a group that doesn't end`);
  write(`why_${k}`, 48, 44, out);
}
