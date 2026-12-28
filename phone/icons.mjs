// Writes the signs of web/icons.js the way Android wants them, white on the color of each program.   node phone/icons.mjs FOLDER
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APPS = createRequire(import.meta.url)('../web/icons.js'), to = process.argv[2], XML = '<?xml version="1.0" encoding="utf-8"?>\n';
if (!to) throw new Error('node phone/icons.mjs FOLDER');
const put = (folder, name, text) => { mkdirSync(join(to, folder), { recursive: true }); writeFileSync(join(to, folder, name), XML + text); };
const colors = [];
for (const [k, { light, svg }] of Object.entries(APPS)) {
  if (k === 'messages') continue; // an app of its own
  const parts = [...svg.matchAll(/<(path|circle)\s([^>]*?)\/>/g)].map(([, tag, all]) => {
    const a = Object.fromEntries([...all.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, n, v]) => [n, v]));
    const d = tag === 'path' ? a.d : `M${a.cx - a.r},${a.cy} a${a.r},${a.r} 0 1 1 ${2 * a.r},0 a${a.r},${a.r} 0 1 1 ${-2 * a.r},0 Z`;
    if (a.fill !== 'none') return `<path android:fillColor="#ffffff" android:fillAlpha="${a.opacity ?? 1}" android:pathData="${d}" />`;
    return `<path android:strokeColor="#ffffff" android:strokeWidth="${a['stroke-width']}" android:strokeLineJoin="${a['stroke-linejoin'] ?? 'miter'}" android:strokeLineCap="${a['stroke-linecap'] ?? 'butt'}" android:pathData="${d}" />`;
  });
  if (!parts.length) throw new Error(`${k} has no drawing`);
  put('drawable', `sign_${k}.xml`, `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
<group android:scaleX="2.1" android:scaleY="2.1" android:translateX="24.6" android:translateY="24.6">
${parts.join('\n')}
</group>
</vector>
`);
  put('mipmap-anydpi', `${k}.xml`, `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
<background android:drawable="@color/of_${k}" /><foreground android:drawable="@drawable/sign_${k}" /><monochrome android:drawable="@drawable/sign_${k}" />
</adaptive-icon>
`);
  colors.push(`<color name="of_${k}">${light}</color>`);
}
put('values', 'of.xml', `<resources>\n${colors.join('\n')}\n</resources>\n`);
