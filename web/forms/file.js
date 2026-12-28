// The bytes of a form, in and out. Nothing here touches the page.
//
// In memory a form never changes. An edit makes a new one that shares everything it didn't touch, so old ones cost little to keep.
'use strict';

(() => {
const { VERSION, fromJson, damaged, newId, pack, listed, nameOf } = Forms;

const NAMES = 200; // of windows that saved the file
const EMPTY = '0'; // what an empty file is called until somebody writes in it
const make = (id = newId()) => ({ id, form: {}, items: {}, pictures: {}, answers: {}, gone: {}, kept: {}, seen: {}, more: {} });

function read(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || 0);
  if (!bytes.length) return make(EMPTY);
  let o;
  try { o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw damaged(bytes[0] === 123 ? undefined : 'This isn’t a file of Allodial Forms.'); }
  try { return fromJson(o); } catch (e) { throw e instanceof RangeError ? damaged() : e; }
}

/** What the answers refer to: for each question the names of its options, rows and columns that were chosen. */
function used(doc) {
  const out = new Map();
  for (const a of Object.values(doc.answers)) for (const q in a.in) {
    let s = out.get(q); if (!s) out.set(q, (s = new Set()));
    const v = a.in[q];
    if (Array.isArray(v)) { for (const x of v) if (typeof x === 'string') s.add(x); } else if (typeof v === 'object') for (const r in v) { s.add(r); for (const c of v[r]) s.add(c); }
  }
  return out;
}
/** A question that was taken out stays in the file for as long as there are answers to it. The same goes for options, and for pictures. */
function tidy(doc) {
  const uses = used(doc), items = {}, pics = new Set([doc.form.pic]);
  for (const [id, o] of Object.entries(doc.items)) {
    const s = uses.get(id);
    if (o.gone && !s) continue;
    let one = o;
    for (const what of ['options', 'rows', 'cols']) if (o[what] && (!Object.keys(o[what]).length || Object.entries(o[what]).some(([k, x]) => x.gone && !s?.has(k)))) {
      const left = Object.fromEntries(Object.entries(o[what]).filter(([k, x]) => !x.gone || s?.has(k)));
      one = { ...one, [what]: Object.keys(left).length ? left : undefined };
    }
    items[id] = one; pics.add(o.pic);
  }
  return { ...doc, items, pictures: Object.fromEntries(Object.entries(doc.pictures).filter(([k]) => pics.has(k))) };
}

const packed = new WeakMap();
/** Things don't change, so what one of them looks like in the file is worked out once. */
function lineOf(o) { let s = packed.get(o); if (s === undefined) packed.set(o, (s = pack(o))); return s; }
function write(doc) {
  const d = tidy(doc), lines = (o) => { const names = Object.keys(o).sort(); return names.length ? `{\n${names.map((k) => `${JSON.stringify(k)}:${lineOf(o[k])}`).join(',\n')}}` : null; };
  const out = [`{"allodial":"forms","version":${VERSION},"id":${JSON.stringify(d.id)}`];
  const add = (name, s) => { if (s) out.push(`${JSON.stringify(name)}:${s}`); };
  add('form', Object.keys(d.form).length && lineOf(d.form)); add('items', lines(d.items)); add('pictures', lines(d.pictures)); add('answers', lines(d.answers));
  add('gone', Object.keys(d.gone).length && pack(Object.keys(d.gone).sort())); add('kept', lines(d.kept));
  for (const k of Object.keys(d.more).sort()) add(k, pack(d.more[k]));
  add('seen', Object.keys(d.seen).length && pack(d.seen));
  return new TextEncoder().encode(`${out.join(',\n')}}\n`);
}
const blank = () => write(make());

/** What somebody who fills it in gets: the questions without answers, without what was taken out, and without the right answers unless
 *  they are shown at the end. */
function toSend(doc) {
  const show = doc.form.quiz && doc.form.show, items = {}, pics = {}, form = {};
  for (const k of Object.keys(doc.form)) if (Object.hasOwn(Forms.FORM, k) && !['closed', 'shut'].includes(k)) form[k] = doc.form[k];
  if (!show) { delete form.quiz; delete form.show; }
  if (doc.pictures[form.pic]) pics[form.pic] = doc.pictures[form.pic];
  for (const [id, o] of listed(doc.items)) {
    if (!Forms.isKnown(o.kind)) continue;
    const one = {}, choice = Forms.FAMILY[o.kind] === 'choice', grid = o.kind === 'grid';
    for (const k of Object.keys(o)) if (Object.hasOwn(Forms.ITEM, k)) one[k] = o[k];
    if (!show) for (const k of ['points', 'right', 'why']) delete one[k];
    if (!choice) for (const k of ['options', 'other', 'mix']) delete one[k];
    if (!grid) for (const k of ['rows', 'cols', 'many', 'once']) delete one[k];
    if (!Forms.checkOf(o)) delete one.check;
    for (const what of ['options', 'rows', 'cols']) if (one[what]) one[what] = Object.fromEntries(listed(one[what]));
    items[id] = one;
    if (doc.pictures[o.pic]) pics[o.pic] = doc.pictures[o.pic];
  }
  return { allodial: 'forms', version: VERSION, id: doc.id, form, items, pictures: pics };
}

// ---- for Drive ------------------------------------------------------------------------------------------------------------------

/** The title and the first questions, for the small picture. */
function preview(bytes) {
  const d = read(bytes), paras = [];
  if (d.form.about) paras.push(d.form.about.slice(0, 200));
  for (const [, o] of listed(d.items)) {
    if (paras.length > 11) break;
    if (o.title) paras.push(o.title.slice(0, 120));
    if (Forms.FAMILY[o.kind] === 'choice') for (const [k] of listed(o.options).slice(0, 3)) paras.push(`○ ${nameOf(o, 'options', k).slice(0, 60)}`);
  }
  return { title: d.form.title || 'Untitled form', paras: paras.length ? paras : ['No questions yet'] };
}
/** All of its words, for searching. */
function text(bytes) {
  const d = read(bytes), out = [d.form.title, d.form.about, d.form.thanks, d.form.back];
  for (const [, o] of listed(d.items, true)) { out.push(o.title, o.about, o.low, o.high); for (const what of ['options', 'rows', 'cols']) for (const [, x] of listed(o[what], true)) out.push(x.text); }
  for (const a of Object.values(d.answers)) {
    for (const q in a.in) { const v = a.in[q]; if (typeof v === 'string' || typeof v === 'number') out.push(String(v)); else if (Array.isArray(v)) for (const x of v) if (x.other) out.push(x.other); }
    for (const q in a.left) out.push(...a.left[q]);
  }
  for (const k of Object.values(d.kept)) out.push(k.text);
  return out.filter(Boolean).join('\n');
}

Object.assign(Forms, { NAMES, EMPTY, make, read, write, tidy, used, blank, toSend, preview, text, lineOf, imports: {}, exports: {} });
})();
