// Writes the signs of web/icons.js as drawings for this app, which shows all of them where somebody gets their key.   node messages/phone/signs.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const APPS = createRequire(import.meta.url)('../../web/icons.js');
for (const [k, { svg }] of Object.entries(APPS)) {
  const parts = [...svg.matchAll(/<(path|circle)\s([^>]*?)\/>/g)].map(([, tag, all]) => {
    const a = Object.fromEntries([...all.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, n, v]) => [n, v]));
    const d = tag === 'path' ? a.d : `M${a.cx - a.r},${a.cy} a${a.r},${a.r} 0 1 1 ${2 * a.r},0 a${a.r},${a.r} 0 1 1 ${-2 * a.r},0 Z`;
    if (a.fill !== 'none') return `    <path android:fillColor="#ffffff" android:fillAlpha="${a.opacity ?? 1}" android:pathData="${d}" />`;
    return `    <path android:strokeColor="#ffffff" android:strokeWidth="${a['stroke-width']}" android:strokeLineJoin="${a['stroke-linejoin'] ?? 'miter'}" android:strokeLineCap="${a['stroke-linecap'] ?? 'butt'}" android:pathData="${d}" />`;
  });
  if (!parts.length) throw new Error(`${k} has no drawing`);
  writeFileSync(new URL(`res/drawable/app_${k}.xml`, import.meta.url), `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by signs.mjs -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="28dp" android:height="28dp" android:viewportWidth="28" android:viewportHeight="28">
${parts.join('\n')}
</vector>
`);
}
