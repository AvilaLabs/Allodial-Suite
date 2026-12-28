// The old cryptography for files with a password, against the published examples, and files that other programs locked.
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { Pdf, PDF, check, same, done, seed, tools } from './lib.mjs';

// Only the test reaches in, so what is private is read out of the script itself.
const source = readFileSync(join(PDF, 'filters.js'), 'utf8'), block = source.slice(source.indexOf('(() => {') + 8, source.indexOf('Object.assign(Pdf, { unlock, plain })'));
const { rc4, md5, sha256, sha512, aes } = vm.runInThisContext(`(() => {${block}; return { rc4, md5, sha256, sha512, aes }; })()`);
const hex = (b) => Buffer.from(b).toString('hex'), un = (s) => new Uint8Array(Buffer.from(s.replace(/\s/g, ''), 'hex')), txt = (s) => new Uint8Array(Buffer.from(s, 'latin1'));

// ---- published examples ------------------------------------------------------------------------------------------------------------

// RFC 1321
for (const [t, w] of [['', 'd41d8cd98f00b204e9800998ecf8427e'], ['a', '0cc175b9c0f1b6a831c399e269772661'], ['abc', '900150983cd24fb0d6963f7d28e17f72'], ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'], ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b'], ['12345678901234567890123456789012345678901234567890123456789012345678901234567890', '57edf4a22be3c955ac49da2e2107b67a']]) same(`MD5 of “${t.slice(0, 20)}”`, hex(md5(txt(t))), w);
// RFC 6229, keys of 40 and 128 bits, the bytes at 0 and at 4096
const run = (k) => hex(rc4(un(k), new Uint8Array(4112)));
same('RC4, 40 bits', [run('0102030405').slice(0, 32), run('0102030405').slice(-32)], ['b2396305f03dc027ccc3524a0a1118a8', 'ff25b58995996707e51fbdf08b34d875']);
same('RC4, 128 bits', [run('0102030405060708090a0b0c0d0e0f10').slice(0, 32), run('0102030405060708090a0b0c0d0e0f10').slice(-32)], ['9ac7cc9a609d1ef7b2932899cde41b97', 'a36a4c301ae8ac13610ccbc12256cacc']);
// FIPS 180-4, the examples of NIST
same('SHA-256', hex(sha256(txt('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
same('SHA-256, two blocks', hex(sha256(txt('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
same('SHA-384', hex(sha512(txt('abc'), 48)), 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7');
same('SHA-512', hex(sha512(txt('abc'))), 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f');
// SP 800-38A, F.2.1 to F.2.6
const P = un('6bc1bee22e409f96e93d7e117393172a ae2d8a571e03ac9c9eb76fac45af8e51 30c81c46a35ce411e5fbc1191a0a52ef f69f2445df4f9b17ad2b417be66c3710'), IV = un('000102030405060708090a0b0c0d0e0f');
for (const [n, k, c] of [['128', '2b7e151628aed2a6abf7158809cf4f3c', '7649abac8119b246cee98e9b12e9197d 5086cb9b507219ee95db113a917678b2 73bed6b8e3c1743b7116e69e22229516 3ff1caa1681fac09120eca307586e1a7'], ['256', '603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4', 'f58c4c04d6e5f1ba779eabfb5f7bfbd6 9cfc4e967edb808d679f777bc6702c7d 39f23369a9d9bacfa530e26304231461 b2eb05e2c39be9fcda6c19078c6a9d1b']]) {
  same(`AES-${n}, there`, hex(aes(un(k), IV, P, false)), c.replace(/ /g, '')); same(`AES-${n}, back`, hex(aes(un(k), IV, un(c), true)), hex(P));
}
// And every length against another program's.
{
  const r = seed(5), b = new Uint8Array(400).map(() => r() * 256); let ok = true;
  for (let n = 0; n <= 400 && ok; n++) { const x = b.subarray(0, n); for (const [name, f] of [['md5', md5], ['sha256', sha256], ['sha384', (q) => sha512(q, 48)], ['sha512', sha512]]) if (hex(f(x)) !== createHash(name).update(x).digest('hex')) { ok = false; check(`${name} of ${n} bytes`, false); } }
  check('MD5 and SHA-2 of every length up to 400', ok); ok = true;
  for (let i = 0; i < 300; i++) { const k = randomBytes(i & 1 ? 32 : 16), v = randomBytes(16), x = randomBytes(16 * (1 + i % 20)), name = `aes-${k.length * 8}-cbc`, c = createCipheriv(name, k, v).setAutoPadding(false), d = createDecipheriv(name, k, v).setAutoPadding(false); ok &&= hex(aes(k, v, x, false)) === c.update(x).toString('hex') && hex(aes(k, v, x, true)) === d.update(x).toString('hex'); }
  check('AES against OpenSSL', ok);
}

// ---- files that other programs locked ---------------------------------------------------------------------------------------------

const F = '/Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>', META = '<x:xmpmeta xmlns:x="adobe:ns:meta/">what the file says about itself</x:xmpmeta>';
/** One of everything that can hold a string or a stream: details, notes, a field, a picture, a file inside, and what the file says about itself. */
const example = () => {
  const px = new Uint8Array(48 * 48 * 3).map((_, i) => i * 7), k = new Pdf.Book(tools.pdf([['/Type/XObject/Subtype/Image/Width 48/Height 48/BitsPerComponent 8/ColorSpace/DeviceRGB', px], ['/Type/EmbeddedFile', 'a file inside of the file'], ['/Type/Metadata/Subtype/XML', META]],
    'BT /F1 20 Tf 72 700 Td (The river runs behind the mill) Tj 0 -30 Td (Zeile zwei) Tj ET q 200 0 0 200 72 400 cm /P Do Q', `${F}/XObject<</P 1 0 R>>`, [0, 0, 612, 792], '/Annots[<</Type/Annot/Subtype/Text/Rect[300 600 320 620]/Contents(A note \\(with\\) brackets)/T(Ann)>>]'));
  k.do('', (t) => { t.editTrailer((d) => d.set('Info', t.add(t.dict([['Title', Pdf.string('Übung Ω')], ['Author', 'Ann Example']]))).set('ID', ['0123456789abcdef', '0123456789abcdef'])); t.root((r) => r.set('Metadata', new Pdf.Ref(3)).set('Names', t.dict([['EmbeddedFiles', t.dict([['Names', ['in.txt', t.dict([['Type', Pdf.N('Filespec')], ['F', 'in.txt'], ['EF', t.dict([['F', new Pdf.Ref(2)]])]])]]])]]))); });
  return k.bytes();
};
/** Everything a file holds, with what a reference leads to in its place, so that numbers don't count. */
const spread = (doc) => {
  const at = new Map(), go = (x, k) => {
    if (x instanceof Pdf.Ref) { if (at.has(x.num)) return `#${at.get(x.num)}`; at.set(x.num, at.size); return go(doc.get(x), k); }
    if (Array.isArray(x)) return `[${x.map((v) => go(v, k)).join(' ')}]`; const d = x instanceof Pdf.Stream ? x.dict : x;
    if (d instanceof Pdf.Dict) return `<<${[...d.map].filter(([n]) => !['Length', 'Filter', 'DecodeParms', 'Extensions'].includes(n)).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([n, v]) => `/${n} ${go(v, n)}`).join('')}>>${x instanceof Pdf.Stream ? hex(md5(x.data())) : ''}`;
    return x === null || x === undefined ? '' : Pdf.write(x);
  };
  return ['Root', 'Info'].map((k) => go(doc.trailer.raw(k), k)).join('\n');
};
const kind = (f) => { try { f(); return 'opened'; } catch (e) { return e instanceof Pdf.Trouble ? e.kind : `CRASH ${e.stack}`; } };
const dir = tools.dir(), plainFile = example(), here = join(dir, 'plain.pdf'); writeFileSync(here, plainFile);
const want = spread(new Pdf.Doc(plainFile)), utf = (s) => hex(new TextEncoder().encode(s)), lat = (s) => hex(txt(s));
const jobs = [
  { r: 2, name: 'RC4, 40 bits, revision 2' }, { r: 3, name: 'RC4, 128 bits, revision 3' }, { r: 3, name: 'the same with packs', packs: true }, { r: 4, name: 'RC4 with crypt filters, revision 4' }, { r: 4, name: 'AES, 128 bits', aes: true }, { r: 4, name: 'AES, 128 bits, with packs', aes: true, packs: true }, { r: 4, name: 'AES, 128 bits, with readable metadata', aes: true, meta: false }, { r: 4, name: 'RC4, 128 bits, with readable metadata', meta: false },
  { r: 5, name: 'AES, 256 bits, revision 5' }, { r: 5, name: 'AES, 256 bits, revision 5, with packs', packs: true }, { r: 6, name: 'AES, 256 bits, revision 6' }, { r: 6, name: 'AES, 256 bits, revision 6, with packs', packs: true }, { r: 6, name: 'AES, 256 bits, with readable metadata', meta: false }, { r: 6, name: 'AES, 256 bits, for the web', fast: true, packs: true }, { r: 3, name: 'RC4, 128 bits, for the web', fast: true },
];
const words = [['pass word', 'the owner'], ['Grüße 1é', 'Façade ü']], list = [];
for (const [i, j] of jobs.entries()) for (const [k, [u, o]] of words.entries()) list.push({ ...j, from: here, to: join(dir, `${i}-${k}.pdf`), u, o, user: j.r > 4 ? utf(u) : lat(u), owner: j.r > 4 ? utf(o) : lat(o) });
for (const r of [2, 3, 4, 5, 6]) list.push({ r, name: `no password, but limits, revision ${r}`, aes: r === 4, from: here, to: join(dir, `free-${r}.pdf`), u: '', o: 'the owner', user: '', owner: lat('the owner'), may: false });
list.push({ r: 6, name: 'a password in other letters', from: here, to: join(dir, 'letters.pdf'), u: 'Привет мир 世界', o: '🔑 key', user: utf('Привет мир 世界'), owner: utf('🔑 key') }, { r: 6, name: 'a password of 200 letters', from: here, to: join(dir, 'long.pdf'), u: 'x'.repeat(200), o: 'y'.repeat(200), user: utf('x'.repeat(127)), owner: utf('y'.repeat(127)) }, { r: 4, aes: true, name: 'an old password longer than 32', from: here, to: join(dir, 'long4.pdf'), u: 'x'.repeat(40), o: 'y'.repeat(40), user: lat('x'.repeat(40)), owner: lat('y'.repeat(40)) });
let made = true; try { execFileSync('python3', [join(PDF, 'tests/lock.py')], { input: JSON.stringify(list), stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { made = false; if (e.status === 3 || e.code === 'ENOENT') console.log('left out: libqpdf isn’t here, so no files of other programs were opened'); else check('the files could be made', false, String(e.stderr || e)); }
const read = (f) => new Uint8Array(readFileSync(f));
if (made) for (const j of process.env.QUICK ? list.slice(0, 2) : list) {
  const b = read(j.to), was = hex(md5(b)); check(`${j.name}: is encrypted`, /\/Encrypt /.test(Pdf.raw(b)) && !Pdf.raw(b).includes('Ann Example'));
  for (const [who, w] of [['user', j.u], ['owner', j.o]]) {
    let p; try { p = Pdf.plain(b, w); } catch (e) { check(`${j.name}, ${who}, “${w.slice(0, 12)}”`, false, e.message); continue; }
    same(`${j.name}, ${who}, “${w.slice(0, 12)}”: who`, p.lock.by, who); check(`${j.name}, ${who}, “${w.slice(0, 12)}”: everything in it`, spread(p.doc) === want, spread(p.doc).slice(0, 900));
    check(`${j.name}: what is in memory has no encryption`, !p.doc.lock && !p.doc.trailer.has('Encrypt')); same(`${j.name}: limits`, p.lock.limits, j.may === false && who === 'user' ? ['print', 'change', 'copy', ...(j.r > 2 ? ['fill'] : [])] : []);
  }
  if (j.u) { same(`${j.name}: asks`, kind(() => Pdf.plain(b)), 'locked'); same(`${j.name}: a wrong one`, kind(() => Pdf.plain(b, `${j.u.slice(0, 20)}x`)), 'locked'); same(`${j.name}: preview`, Pdf.preview(b).locked, true); same(`${j.name}: isn’t searched`, await Pdf.text(b), ''); } else { check(`${j.name}: preview`, Pdf.preview(b).title.startsWith('The river')); check(`${j.name}: is searched`, (await Pdf.text(b)).includes('mill')); }
  same(`${j.name}: the bytes stay`, hex(md5(b)), was);
}


// Other programs, and other lengths of a key. Each page is drawn by poppler twice: from the file with its password, and from what was opened here.
const there = (c) => { try { execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; } }, out = join(dir, 'open.pdf');
const drawn = (f, w = []) => hex(md5(new Uint8Array(execFileSync('pdftoppm', ['-r', '60', ...w, f], { maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'ignore'] }))));
function compare(name, f, u, o) { for (const w of [u, o]) { let p; try { p = Pdf.plain(read(f), w); } catch (e) { check(name, false, e.message); continue; } writeFileSync(out, p.doc.whole); check(`${name}: looks the same, “${w}”`, drawn(out) === drawn(f, ['-opw', o]) && p.doc.pages.length > 0); } same(`${name}: a wrong one`, kind(() => Pdf.plain(read(f), 'nothing')), 'locked'); }
if (tools.pdftoppm && made) for (const j of list.filter((q) => q.u === 'pass word')) compare(`${j.name}, drawn`, j.to, j.u, j.o);
// Ghostscript may only write into the usual places on some systems, so it gives its file through a pipe.
if (tools.pdftoppm && there('gs')) for (const [r, long] of [[2, 40], [3, 40], [3, 56], [3, 64], [3, 96], [3, 128]]) { const f = join(dir, `gs-${r}-${long}.pdf`); writeFileSync(f, execFileSync('gs', ['-q', '-dBATCH', '-dNOPAUSE', '-dSAFER', '-sDEVICE=pdfwrite', `-dEncryptionR=${r}`, `-dKeyLength=${long}`, '-sUserPassword=reader', '-sOwnerPassword=writer', '-sOutputFile=%stdout', '-'], { input: plainFile, maxBuffer: 1e8, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, TMPDIR: '/tmp' } })); compare(`Ghostscript, revision ${r}, ${long} bits`, f, 'reader', 'writer'); } else console.log('left out: Ghostscript or poppler isn’t here');
if (tools.pdftoppm && process.env.OFFICE && there('soffice')) { // it takes a while to start
  const t = join(dir, 'letter.txt'), f = join(dir, 'letter.pdf'); writeFileSync(t, 'The river runs behind the mill.\nGrüße');
  const office = (more) => execFileSync('soffice', [`-env:UserInstallation=file://${dir}/office`, '--headless', '--convert-to', `pdf:writer_pdf_Export:${JSON.stringify(more)}`, '--outdir', dir, t], { stdio: 'pipe' }), v = (type, value) => ({ type, value: String(value) });
  // Poppler loses the end of some streams that LibreOffice encrypts with 256 bits, so here the one without a password is the measure.
  office({}); const bare = drawn(f);
  for (const n of [15, 16, 17, 20]) { office({ EncryptFile: v('boolean', true), DocumentOpenPassword: v('string', 'lesen'), RestrictPermissions: v('boolean', true), PermissionPassword: v('string', 'schreiben'), SelectPdfVersion: v('long', n) }); for (const w of ['lesen', 'schreiben']) { const p = Pdf.plain(read(f), w); writeFileSync(out, p.doc.whole); check(`LibreOffice, version ${n}: looks the same, “${w}”`, drawn(out) === bare); } }
}

// ---- kinds no program here makes, written with OpenSSL's AES and MD5 ---------------------------------------------------------------

/** A file of revision 4 with crypt filters of its own. `o.seal(num, bytes)` is its AES. */
function own({ stm = 'StdCF', str = 'StdCF', eff = null, crypt = '', length = 128, extra = '', filter = '/Filter/Standard', cfm = 'AESV2' } = {}) {
  const pad = un('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a'), M = (...b) => { const c = createHash('md5'); for (const x of b) c.update(x); return new Uint8Array(c.digest()); }, id = txt('0123456789abcdef'), O = M(txt('any owner')), OO = Pdf.join([O, O]), first = (b) => { let k = b; for (let i = 0; i < 50; i++) k = M(k); return k; };
  const key = first(M(Pdf.join([txt('secret'), pad]).subarray(0, 32), OO, un('fcffffff'), id)); let u = M(pad, id); for (let i = 0; i < 20; i++) u = rc4(key.map((x) => x ^ i), u);
  const seal = (n, b) => { const k = M(key, new Uint8Array([n, 0, 0, 0, 0]), txt('sAlT')), v = randomBytes(16), c = createCipheriv('aes-128-cbc', k, v); return Pdf.join([v, c.update(b), c.final()]); }, H = (b) => `<${hex(b)}>`;
  const page = 'BT /F1 20 Tf 72 700 Td (The river runs behind the mill) Tj ET', file = txt('a file inside of the file'), s = (on, n, b) => (on ? seal(n, b) : b), stream = (d, b) => Pdf.join([txt(`<<${d}/Length ${b.length}>>stream\n`), b, txt('\nendstream')]), objs = [
    txt('<</Type/Catalog/Pages 2 0 R/Names<</EmbeddedFiles<</Names[]>>>>/AF[6 0 R]>>'), txt('<</Type/Pages/Kids[3 0 R]/Count 1>>'), txt(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<<${F}>>>>`), crypt ? stream(crypt, txt(page)) : stream('', s(stm !== 'Identity', 4, txt(page))),
    txt(`<</Title${H(s(str !== 'Identity', 5, txt('A quiet title')))}>>`), stream('/Type/EmbeddedFile', s((eff ?? stm) !== 'Identity', 6, file)), txt(`<<${filter}/V 4/R 4/Length ${length}/P -4/O ${H(OO)}/U ${H(Pdf.join([u, new Uint8Array(16)]))}/CF<</StdCF<</CFM/${cfm}/AuthEvent/DocOpen/Length 16>>>>/StmF/${stm}/StrF/${str}${eff ? `/EFF/${eff}` : ''}${extra}>>`)];
  const parts = [txt('%PDF-1.7\n')], at = []; let n = parts[0].length; const put = (b) => { parts.push(b); n += b.length; }; objs.forEach((b, i) => { at.push(n); put(txt(`${i + 1} 0 obj\n`)); put(b); put(txt('\nendobj\n')); });
  parts.push(txt(`xref\n0 8\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 8/Root 1 0 R/Info 5 0 R/Encrypt 7 0 R/ID[${H(id)}${H(id)}]>>\nstartxref\n${n}\n%%EOF\n`)); return Pdf.join(parts);
}
for (const [name, o] of [['streams and strings', {}], ['only streams', { str: 'Identity' }], ['only strings', { stm: 'Identity' }], ['a file inside that isn’t encrypted', { eff: 'Identity' }], ['only a file inside', { stm: 'Identity', str: 'Identity', eff: 'StdCF' }], ['a stream that names Identity for itself', { crypt: '/Filter[/Crypt]/DecodeParms[<</Name/Identity>>]' }], ['the same without a list', { crypt: '/Filter/Crypt' }], ['a length in bytes', { length: 16 }], ['no length that makes sense', { length: 7 }]]) {
  let d; try { d = Pdf.plain(own(o), 'secret').doc; } catch (e) { check(name, false, e.stack); continue; }
  same(name, [(await Pdf.text(d.whole)).trim(), d.trailer.dict('Info').get('Title'), Pdf.raw(d.root.list('AF')[0].data())], ['The river runs behind the mill', 'A quiet title', 'a file inside of the file']);
}

// ---- what can't be opened, and damage ------------------------------------------------------------------------------------------------

const says = (f) => { try { f(); return 'opened'; } catch (e) { return e instanceof Pdf.Trouble ? `${e.kind}: ${e.message}` : `CRASH ${e.stack}`; } };
check('certificates are told', /^sealed: .*certificates/.test(says(() => Pdf.plain(own({ filter: '/Filter/Adobe.PubSec/SubFilter/adbe.pkcs7.s5' }), 'secret'))));
check('an unknown program is told', /^sealed: .*doesn’t know/.test(says(() => Pdf.plain(own({ filter: '/Filter/Somebody.Else' }), 'secret')))); check('an unknown method too', /^sealed: .*doesn’t know/.test(says(() => Pdf.plain(own({ cfm: 'AESV9' }), 'secret'))));
for (const [n, a, z] of [['no /O', /\/O <[^>]*>/, ''], ['a short /U', /\/U <[^>]*>/, '/U <00>'], ['no filters', /\/CF<<.*?>>>>/, ''], ['numbers for names', /\/StmF\/StdCF/, '/StmF 12'], ['nothing in it', /<<\/Filter\/Standard.*?\/StrF\/StdCF>>/, '<<>>'], ['another object there', /<<\/Filter\/Standard.*?\/StrF\/StdCF>>/, '[1 2 3]'], ['the version is a text', /\/V 4/, '/V(4)'], ['itself', /<<\/Filter\/Standard.*?\/StrF\/StdCF>>/, '7 0 R']]) { const raw = Pdf.raw(own()); check(`${n}: the damage was made`, a.test(raw)); const s = says(() => Pdf.plain(txt(raw.replace(a, z)), 'secret')); check(`${n}: a message`, /^(sealed|locked): |^opened$/.test(s), s); }
{ // The table is wrong, so the objects have to be looked for
  const raw = Pdf.raw(own()); same('a wrong table', (await Pdf.text(Pdf.plain(txt(raw.replace(/startxref\n\d+/, 'startxref\n5')), 'secret').doc.whole)).trim(), 'The river runs behind the mill'); same('a table that is off by a few bytes', (await Pdf.text(Pdf.plain(txt(`${raw.slice(0, 9)}%%%%%%\n${raw.slice(9)}`), 'secret').doc.whole)).trim(), 'The river runs behind the mill'); same('a wrong table asks too', kind(() => Pdf.plain(txt(raw.replace(/startxref\n\d+/, 'startxref\n5')))), 'locked');
  if (made) for (const j of list.filter((q) => q.packs && q.u === 'pass word')) { const b = read(j.to), raw2 = Pdf.raw(b).replace(/startxref\n\d+/g, 'startxref\n5'); check(`${j.name}: with a wrong table`, says(() => { const p = Pdf.plain(txt(raw2), j.u); if (spread(p.doc) !== want) throw new Error('something else came out'); }) === 'opened'); }
}

// ---- writing and merging ---------------------------------------------------------------------------------------------------------------

if (made) {
  const by = (n) => read(list.find((j) => j.name === n).to), put = (b, w, y) => { const k = new Pdf.Book(Pdf.plain(b, w).doc); k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'box', rect: [100, y, 200, y + 50], color: [1, 0, 0], width: 2 })); return k.bytes(); };
  for (const j of list.filter((q) => ['pass word', ''].includes(q.u))) { const b = read(j.to), had = Pdf.marksOf(new Pdf.Doc(plainFile), 0).length, one = put(b, j.u, 100), two = put(b, j.u, 300); check(`${j.name}: changed, it has no encryption`, !Pdf.plain(one).lock && !Pdf.raw(one).includes('/Encrypt') && Pdf.marksOf(new Pdf.Doc(one), 0).length === had + 1); if (tools.pdftotext) check(`${j.name}: and another program reads it`, /river/.test(tools.words(one))); if (j.u) same(`${j.name}: merging needs the password`, kind(() => Pdf.merge(b, one, two)), 'locked'); else same(`${j.name}: is merged`, Pdf.marksOf(new Pdf.Doc(Pdf.merge(b, one, two)), 0).length, had + 2); same(`${j.name}: if only one changed, that one`, kind(() => { if (Pdf.merge(b, b, one) !== one) throw new Error(); }), 'opened'); }
  let wrote = 'nothing'; try { const d = new Pdf.Doc(by('no password, but limits, revision 4')); Pdf.append(d, new Map([[1, null]])); wrote = 'something'; } catch (e) { /* that is right */ } same('nothing is written behind an encrypted file', wrote, 'nothing');
}
check('the script gives out nothing that could lock a file', ['rc4', 'md5', 'aes', 'sha256', 'sha512', 'hash'].every((k) => !(k in Pdf)));

// ---- random damage: a message or a file, never a crash, and never for long --------------------------------------------------------------

{
  const r = seed(+process.env.SEED || 11), from = [own(), ...(made ? list.filter((j) => j.u === 'pass word').map((j) => read(j.to)) : [])], n = +process.env.CASES || 1500, t = {}; let slow = 0, crash = null;
  for (let i = 0; i < n && !crash; i++) {
    const at = i % from.length, b = from[at].slice(), raw = Pdf.raw(b), enc = raw.indexOf('/Filter /Standard') >= 0 ? raw.indexOf('/Filter /Standard') : raw.indexOf('/Filter/Standard');
    for (let k = 1 + Math.floor(r() * 6); k--; ) { const near = r() < 0.6 && enc >= 0; b[Math.min(b.length - 1, Math.max(0, near ? enc - 300 + Math.floor(r() * 900) : Math.floor(r() * b.length)))] = r() < 0.5 ? r() * 256 : 48 + r() * 10; }
    const cut = r() < 0.1 ? b.subarray(0, Math.floor(r() * b.length)) : b, start = performance.now(), k = kind(() => { const p = Pdf.plain(cut, at ? 'pass word' : 'secret'); if (p.doc.pages.length) { const g = Pdf.textSteps(p.doc, p.doc.pages[0], 50); while (!g.next().done); } }), took = performance.now() - start;
    slow = Math.max(slow, took); const w = k.startsWith('CRASH') ? 'crash' : k; t[w] = (t[w] || 0) + 1; if (w === 'crash') { crash = k; if (process.env.KEEP) writeFileSync(process.env.KEEP, cut); }
  }
  check(`${n} damaged files`, !crash, crash || ''); check('none takes long', slow < 2500, `${slow} ms`); if (process.env.ALL) console.log(t, `${slow.toFixed(0)} ms at most`);
}
{ // The rounds of the newest hash end by themselves, whatever was put in
  const r = seed(3), { hash } = vm.runInThisContext(`(() => {${block}; return { hash }; })()`); let most = 0; for (let i = 0; i < 150; i++) { const t = performance.now(); hash(new Uint8Array(127).map(() => r() * 256), new Uint8Array(8).map(() => r() * 256), new Uint8Array(48).map(() => r() * 256), 6); most = Math.max(most, performance.now() - t); } check('the rounds end', most < 1000, `${most} ms`);
}
done();
