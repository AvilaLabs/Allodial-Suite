// Files to try things on: a few that are made here, and, if CORPUS names a folder, every PDF in it.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Pdf, tools } from './lib.mjs';

const F = '/Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>/F2<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>>>';
const text = Array.from({ length: 30 }, (_, i) => `BT /F${1 + i % 2} 12 Tf 72 ${740 - i * 20} Td (Line ${i} of a letter with some words in it) Tj ET`).join('\n');
export const files = new Map([
  ['letter', tools.pdf([], text, F)],
  ['drawing', tools.pdf([['/Type/XObject/Subtype/Form/BBox[0 0 50 50]', '1 0 0 rg 0 0 50 50 re f']], 'q 0 0 1 RG 3 w 100 100 m 200 300 300 50 400 400 c S Q q 1 0 0 1 200 500 cm /X Do Q', '/XObject<</X 1 0 R>>')],
]);
if (process.env.CORPUS) for (const f of readdirSync(process.env.CORPUS).sort()) if (/\.pdf$/i.test(f) && statSync(join(process.env.CORPUS, f)).size < 5e6) files.set(f, new Uint8Array(readFileSync(join(process.env.CORPUS, f))));
{ // the same letter with its objects in packs
  const d = new Pdf.Doc(files.get('letter')); files.set('packed', Pdf.whole(d));
}
