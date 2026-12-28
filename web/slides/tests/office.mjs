// PowerPoint files: a deck written as one and read again, the same through LibreOffice if it is installed, and files that are
// damaged or made to do harm.   node web/slides/tests/office.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { S, F, X, T, G, PNG, tests, chance } from './made.mjs';
const Zip = createRequire(import.meta.url)('../../zip.js'), { check, say, end } = tests('office'), rnd = chance(3);
const buf = async (blob) => new Uint8Array(await (await blob).arrayBuffer()), near = (a, b, by = 1) => a && b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by);
const TMP = existsSync('/dev/shm') ? '/dev/shm/allodial-slides' : join(tmpdir(), 'allodial-slides');
mkdirSync(TMP, { recursive: true });
const dir = mkdtempSync(TMP + '/office-');

/** A deck with one of everything. */
function full() {
  const p = (t, a = {}, look = {}) => F.para(F.newId(), F.shape(a), [F.run(t, F.look(look))]), o = (id, kind, box, a = {}, more = {}) => F.object({ id, kind, box, a, ...more });
  let d = F.make({ theme: F.readTheme({ name: 'margin' }), numbers: 1, footer: 'Garden & courtyard', pics: new Map([['p1', { type: 'image/png', bytes: PNG }]]) });
  const put = (s, role, text) => ({ ...s, objects: s.objects.map((q) => (q.a.role === role ? { ...q, text } : q)) });
  const one = put(put({ ...X.newSlide(d, 'title'), id: 'one' }, 'title', [p('A “title” & <more>')]), 'subtitle', [p('Under it')]);
  let two = put({ ...X.newSlide(d, 'content'), id: 'two', a: F.take({ trans: 'push' }, F.SLIDE) }, 'title', [p('Lists')]);
  two = put(two, 'body', [p('First', { list: 'bullet' }), p('Deeper', { list: 'bullet', level: 1 }), F.para('m', F.shape({ list: 'number' }), [F.run('Mixed '), F.run('bold', F.look({ bold: 1 })), F.run(' red', F.look({ ink: '#cc0000' })), F.run(' site', F.look({ link: 'https://example.org/a?b=1&c=2' }))]), p('Centred', { align: 'center', above: 12 }, { pt: 30, slant: 1, u: 1 })]);
  two = { ...two, notes: [p('Say this first.'), p('Then that.')], steps: [{ id: 's1', a: { on: two.objects[1].id, how: 'fade', by: 'para' } }] };
  const forms = Object.keys(G.FORMS), shapes = { id: 'shapes', layout: 'blank', a: F.take({ trans: 'move', fill: 'a1~80', wait: 4 }, F.SLIDE), notes: F.readText([], undefined, 'notes'), steps: [], objects: forms.map((form, i) => o('f' + i, 'shape', [20 + (i % 10) * 92, 20 + Math.floor(i / 10) * 100, 70, 60], { form, fill: ['a1', 'a2~40', '#336699', 'ink~70'][i % 4], stroke: 'ink', thick: 1.5, adj: G.FORMS[form].adj.length && i % 2 ? G.FORMS[form].adj.map((v) => (Math.abs(v) > 1 ? v + 10 : v * 0.8)) : undefined })) };
  const things = { id: 'things', layout: 'blank', a: F.take({ skip: 1 }, F.SLIDE), notes: F.readText([], undefined, 'notes'), objects: [
    o('a', 'shape', [60, 60, 160, 80], { form: 'roundRect', fill: [45, 'a1', 'a2'], turn: 30, shade: 1, alt: 'A box' }, { text: [p('In a box', { align: 'center' })] }), o('b', 'shape', [400, 60, 160, 80], { form: 'rect', fill: 'a3', group: ['g1'] }), o('c', 'shape', [600, 160, 100, 80], { form: 'ellipse', fill: 'a4', clear: 40, group: ['g1'] }),
    o('l1', 'line', [220, 100, 180, 60], { stroke: 'a2', thick: 3, end: 'arrow', start: 'dot', dash: 'dash', flip: 'v' }), o('l2', 'line', [480, 140, 120, 60], { stroke: 'ink', thick: 1, bend: 'elbow', tie0: ['b', 2], tie1: ['c', 1], form: 'v' }), o('l3', 'line', [100, 300, 200, 90], { stroke: 'ink', thick: 1, bend: 'curve' }),
    o('pic', 'pic', [700, 300, 160, 160], { pic: 'p1', crop: [0.1, 0.2, 0, 0.05], form: 'ellipse', turn: 10, alt: 'Four dots', link: '#one' }), o('path', 'shape', [60, 400, 120, 90], { form: 'path', path: 'M0 1000L500 0C600 300 800 700 1000 1000Z', fill: 'a5' }), o('t', 'text', [300, 400, 260, 40], { fill: 'soft', pad: [10, 5, 10, 5] }, { text: [p('Free text\nin two lines', {}, { pt: 24, face: 'serif' })] })],
    steps: [{ id: 'x1', a: { on: 'a', how: 'appear' } }, { id: 'x2', a: { on: 'b', how: 'move', from: 'left', start: 'with' } }, { id: 'x5', a: { on: 'c', how: 'move', from: 'left', start: 'with' } }, { id: 'x3', a: { on: 'pic', how: 'fade', start: 'after' } }, { id: 'x4', a: { on: 'a', how: 'fade', out: 1 } }] };
  let t = X.newTable(4, 3); const E = F.edit;
  t = { ...t, rows: t.rows.map((r, i) => ({ ...r, cells: r.cells.map((c, j) => [F.para(c[0].id, c[0].a, [F.run(`${i} and ${j}`)])]) })) };
  t.rows[2] = { ...t.rows[2], looks: { [t.cols[0].id]: F.cell({ paint: 'a1~60', across: 'middle' }), [t.cols[2].id]: F.cell({ of: [t.rows[2].id, t.cols[1].id] }) }, cells: [t.rows[2].cells[0], t.rows[2].cells[1], [F.para('hollow', F.docs.NORMAL, [])]] };
  void E;
  const table = { ...X.newSlide(d, 'blank'), id: 'table', objects: [o('tab', 'table', [80, 100, 600, 200], {}, { table: t })] };
  return X.insert(d, 0, one, two, shapes, things, table);
}
const deck = F.read(F.write(full())), out = await S.exports.pptx(F.write(deck), 'Garden');
check('nothing is missing in the PowerPoint file', !out.missed.length, out.missed);
const pptx = await buf(out), files = await Zip.unzip(pptx);
for (const [name, f] of files) if (/\.(xml|rels)$/.test(name)) try { S.pptx.parse(new TextDecoder().decode(await f())); } catch { check(`${name} is XML`, false); }
check('two times gives the same file', Buffer.compare(Buffer.from(pptx), Buffer.from(await buf(await S.exports.pptx(F.write(deck), 'Garden')))) === 0);
{ // everything that is pointed to is there, and has a type
  const types = new TextDecoder().decode(await files.get('[Content_Types].xml')()), lost = [];
  for (const [name, f] of files) if (name.endsWith('.rels')) for (const m of new TextDecoder().decode(await f()).matchAll(/Target="([^"]+)"( TargetMode)?/g)) if (!m[2]) { const base = name.replace(/_rels\/[^/]+$/, '').split('/').filter(Boolean); for (const p of m[1].split('/')) if (p === '..') base.pop(); else base.push(p); if (!files.has(base.join('/'))) lost.push(base.join('/')); }
  check('its parts belong together', !lost.length && [...files.keys()].filter((n) => /^ppt.*\.xml$/.test(n)).every((n) => types.includes(`"/${n}"`)), lost);
}
/** What of the first deck is in the second. */
function compare(what, a, b, exact) {
  const say = (n, ok, x) => check(`${what}: ${n}`, ok, x), words = (d) => S.text(F.write(d)).split('\n').map((s) => s.trim()).filter(Boolean);
  say('as many slides', a.slides.length === b.slides.length, [a.slides.length, b.slides.length]);
  const missing = words(a).filter((s) => !words(b).includes(s)); say('all words', !missing.length, missing);
  const all = (d) => d.slides.map((s) => s.objects.map((o) => ({ ...o, box: T.boxOf(d, s, o) })));
  const [x, y] = [all(a), all(b)], off = [];
  x.forEach((l, i) => l.forEach((o, k) => { const p = y[i]?.[k]; if (!p || (p.kind !== o.kind && !(!exact && o.kind === 'text' && p.kind === 'shape')) || (o.kind !== 'table' && !near(o.box, p.box, exact ? 0.2 : 2)) || Math.abs((o.a.turn || 0) - (p.a.turn || 0)) > 0.5) off.push([a.slides[i].id, o.id, o.kind, o.box, o.a.turn, p?.kind, p?.box, p?.a.turn]); }));
  say('everything where it was', !off.length, off);
  const form = []; a.slides[2].objects.forEach((o, i) => { const p = b.slides[2]?.objects[i]; const u = G.FORMS[o.a.form].adj; if (o.a.form !== p?.a.form || (exact && !near(o.a.adj || u, p.a.adj || u, 0.002))) form.push([o.a.form, o.a.adj, p?.a.form, p?.a.adj]); });
  say('every kind of shape', !form.length, form);
  const colour = []; a.slides.forEach((s, i) => s.objects.forEach((o, k) => { const p = b.slides[i]?.objects[k], c = (d, v) => (typeof v === 'string' && v !== 'none' ? T.colour(d, v) : v ? 'mixed' : ''), u = c(a, o.a.fill), v = c(b, p?.a.fill); const rgb = (h) => (h?.[0] === '#' ? [1, 3, 5].map((n) => parseInt(h.slice(n, n + 2), 16)) : [0, 0, 0]); if (o.kind !== 'line' && !G.FORMS[o.a.form]?.open && (!!u !== !!v || !near(rgb(u), rgb(v), 2))) colour.push([o.id, o.a.fill, u, p?.a.fill, v]); }));
  say('the colours', !colour.length, colour);
  const [two, wo] = [a.slides[1], b.slides[1]], list = (s) => s.objects[1]?.text?.map((p) => [p.a.list || '', p.a.level || 0]); say('lists with their levels', JSON.stringify(list(two)) === JSON.stringify(list(wo)), list(wo));
  const m = wo.objects[1].text[2]; say('bold, colours and links in the text', m.runs.some((r) => r.t.trim() === 'bold' && (r.a.bold || T.styleOf(b, wo, wo.objects[1]).weight >= 600)) && m.runs.some((r) => /red/.test(r.t) && r.a.ink === '#cc0000') && m.runs.some((r) => /site/.test(r.t) && r.a.link === 'https://example.org/a?b=1&c=2'), m);
  say('notes', F.plain(wo.notes) === 'Say this first.\nThen that.', F.plain(wo.notes));
  const [th, uh] = [a.slides[3], b.slides[3]], by = (i) => uh.objects[i]?.a || {};
  say('a slide that is skipped', !!uh.a.skip);
  say('lines with their ends', by(3).end === 'arrow' && by(3).start === 'dot' && by(3).dash === 'dash' && by(3).flip === 'v', by(3));
  say('a picture cut to a shape', by(6).form === 'ellipse' && (!exact || near(by(6).crop, [0.1, 0.2, 0, 0.05], 0.002)) && by(6).alt === 'Four dots', by(6));
  say('a group', !!by(1).group && by(1).group?.[0] === by(2).group?.[0] && !by(0).group, [by(1).group, by(2).group]);
  const t = b.slides[4].objects[0]?.table; say('a table with joined cells', t?.rows.length === 4 && t.cols.length === 3 && !!t.rows[2].looks[t.cols[2].id]?.of && F.plain(t.rows[3].cells[2]) === '3 and 2', t);
  say('transitions', b.slides[1].a.trans === 'push' && b.slides[2].a.trans === (exact ? 'move' : b.slides[2].a.trans), [b.slides[1].a, b.slides[2].a]);
  const steps = (s) => s.steps.map((q) => [s.objects.findIndex((o) => o.id === q.a.on), q.a.how, q.a.from || '', q.a.start || '', q.a.out || 0, q.a.by || '']);
  say('steps', JSON.stringify([two, th].map(steps)) === JSON.stringify([wo, uh].map(steps)), [wo, uh].map(steps));
  return { m, th };
}
const again = await S.pptx.open(pptx);
compare('read again', deck, again, true);
check('nothing is said to be left out', !again.missed, again.missed);
check('the layouts keep their kinds and places', again.slides.every((s, i) => { const [p, q] = [T.layoutOf(deck, deck.slides[i]), T.layoutOf(again, s)]; return p.a.kind === q.a.kind && Object.keys(p.roles).sort().join() === Object.keys(q.roles).sort().join(); }), again.slides.map((s) => Object.keys(T.layoutOf(again, s).roles)));
check('the numbers and the line at the bottom', again.numbers === 1 && again.footer === 'Garden & courtyard', [again.numbers, again.footer]);
check('links between slides', again.slides[3].objects[6].a.link === '#' + again.slides[0].id, again.slides[3].objects[6].a);
check('lines hold on to shapes', again.slides[3].objects[4].a.tie0?.[1] === 2 && again.slides[3].objects[4].a.tie1?.[1] === 1, again.slides[3].objects[4]);
check('the text says only what differs from the layout', (() => { const p = again.slides[1].objects[1].text[0]; return Object.keys(p.runs[0].a).length === 0 && !p.a.line && !p.a.below; })(), again.slides[1].objects[1].text[0]);
check('the import gives bytes that can be read', F.read(await S.imports.pptx(pptx)).slides.length === 5);

// Damage, and files made to do harm
{
  let crash = 0; const raw = Buffer.from(pptx);
  const parts = await Promise.all([...files].map(async ([name, f]) => ({ name, data: await f(), modified: new Date(2000, 0, 1) })));
  for (let i = 0; i < 150; i++) {
    const l = parts.map((p) => ({ ...p })), p = l[rnd(l.length)], b = p.data = p.data.slice(); // valid zip, damaged part
    if (rnd(3)) for (let k = 0; k < 1 + rnd(4); k++) b[rnd(b.length)] = 32 + rnd(95); else if (rnd(2)) p.data = b.slice(0, rnd(b.length)); else l.splice(l.indexOf(p), 1);
    try { F.read(await S.imports.pptx(await buf(Zip.zip(l, { type: '' })))); } catch (e) { if (e instanceof TypeError || e instanceof RangeError || !/PowerPoint|file|slides/.test(e.message)) { crash++; if (crash === 1) console.log(e.stack); } }
    const c = raw.slice(0, rnd(3) ? raw.length : rnd(raw.length)); for (let k = 0; k < 5; k++) if (c.length) c[rnd(c.length)] = rnd(256);
    try { await S.imports.pptx(new Uint8Array(c)); } catch (e) { if (!/PowerPoint/.test(e.message)) { crash++; if (crash === 1) console.log(e.stack); } }
  }
  check('damaged files give a message', !crash, crash);
  const change = async (name, f) => buf(Zip.zip(parts.map((p) => (p.name === name ? { ...p, data: f(new TextDecoder().decode(p.data)) } : p)), { type: '' })), fails = async (b) => { const t = Date.now(); try { await S.imports.pptx(b); return ''; } catch (e) { return Date.now() - t < 3000 ? e.message : 'too slow'; } };
  check('entities that grow are turned away', /damaged/.test(await fails(await change('ppt/slides/slide1.xml', (s) => s.replace('?>', '?><!DOCTYPE x [<!ENTITY a "aaaa">]>')))));
  check('and shapes in shapes in shapes', /damaged|too much/.test(await fails(await change('ppt/slides/slide1.xml', (s) => s.replace('</p:spTree>', '<p:grpSp>'.repeat(9000) + '</p:grpSp>'.repeat(9000) + '</p:spTree>')))));
  check('an old PowerPoint file', /password/.test(await fails(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2]))));
  const bad = F.read(await S.imports.pptx(await change('ppt/slides/_rels/slide2.xml.rels', (s) => s.replace('https://example.org/a?b=1&amp;c=2', 'javascript:alert(1)')))); check('links to scripts are dropped', !/javascript/.test(new TextDecoder().decode(F.write(bad))));
  const rel = await change('ppt/slides/_rels/slide4.xml.rels', (s) => s.replace(/Target="[^"]*image1.png"/, 'Target="http://example.org/x.png" TargetMode="External"')), q = await S.pptx.open(rel); check('pictures on the web are not fetched, and it is said', !!q.missed?.some((m) => /web/.test(m)), q.missed);
}
const office = ['/usr/bin/soffice', '/usr/bin/libreoffice'].find(existsSync);
if (!office) say('LibreOffice isn’t here, so nothing went through it.');
else {
  writeFileSync(join(dir, 'a.pptx'), pptx);
  const run = (to, out) => execFileSync('nice', [office, '--headless', `-env:UserInstallation=file://${dir}/lo`, '--convert-to', to, '--outdir', join(dir, out), join(dir, 'a.pptx')], { stdio: 'ignore', timeout: 90000 });
  run('pdf', 'pdf'); run('pptx', 'pptx');
  const pdf = readFileSync(join(dir, 'pdf/a.pdf')).toString('latin1'); check('LibreOffice shows it, without the skipped slide', (pdf.match(/\/Type\s*\/Page\b/g) || []).length === 4, (pdf.match(/\/Type\s*\/Page\b/g) || []).length);
  compare('through LibreOffice', deck, await S.pptx.open(new Uint8Array(readFileSync(join(dir, 'pptx/a.pptx')))), false);
}
rmSync(dir, { recursive: true, force: true });
end();
