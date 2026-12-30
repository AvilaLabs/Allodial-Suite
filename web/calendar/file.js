// The file, and how the edits of two versions become one. Nothing here touches the page.
//
// A file is lines of JSON in UTF-8, one for each thing. The first line is about the whole file, then come the calendars and then the events, each kind
// sorted by its name. The same content is always the same bytes. docs/CALENDAR.md has every part of it. What a later version adds is
// kept and written again, and so are lines that aren't understood.
'use strict';

(() => {
const { DAY, readDay, readWall, dayText, clockText, wallText, toUtc, isZone, readRule, writeRule, mod, tag } = Calendar;
const div = Math.floor, VERSION = 1, MOST = 64e6, NAMES = 60;
const encoder = new TextEncoder();
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** JSON with sorted keys, so the same value is always the same text. */
function steady(v) {
  if (Array.isArray(v)) return `[${v.map(steady).join()}]`;
  if (isObject(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort(byText).map((k) => `${JSON.stringify(k)}:${steady(v[k])}`).join()}}`;
  return JSON.stringify(v ?? null);
}
const same = (a, b) => a === b || (a !== undefined && b !== undefined && steady(a) === steady(b));

// ---- what may be in it ------------------------------------------------------------------------------------------------------------------

const text = (most) => (v) => (typeof v === 'string' && v ? v.slice(0, most).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd') : undefined);
const one = (...l) => (v) => (l.includes(v) ? v : undefined);
const COLOURS = ['green', 'blue', 'red', 'orange', 'yellow', 'purple', 'pink', 'teal', 'brown', 'grey'];
const colour = (v) => (typeof v === 'string' && (COLOURS.includes(v) || /^#[0-9a-f]{6}$/.test(v)) ? v : undefined);
const some = (l) => (l.length ? l : undefined);
/** Which day of a repeating event is meant, by the day it would have been on. If it repeats several times a day, with the time. */
const isKey = (k) => readDay(k) !== null || (typeof k === 'string' && k.length === 16 && readWall(k) !== null);
const keys = (v) => (Array.isArray(v) ? some([...new Set(v.filter(isKey))].slice(0, 20000).sort(byText)) : undefined);
const whole = (lo, hi) => (v) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);
const person = (v) => {
  if (!isObject(v)) return undefined;
  const { mail, name, ...rest } = v, m = address(mail), n = text(400)(name);
  return m || n ? { ...others(rest), ...(m && { mail: m }), ...(n && { name: n }) } : undefined;
};
/** An email address the way we compare it. */
const address = (v) => (typeof v === 'string' && v.length <= 320 && /^[^\s<>"',;:\\\u0000-\u001f]+@[^\s<>"',;:\\@\u0000-\u001f]+$/.test(v.trim()) ? v.trim().toLowerCase() : undefined);
const ANSWERS = ['yes', 'maybe', 'no'];
function guests(v) {
  if (!isObject(v)) return undefined;
  const out = {};
  for (const k of Object.keys(v).sort(byText).slice(0, 5000)) {
    const mail = address(k), g = v[k];
    if (!mail || mail !== k || !isObject(g)) continue;
    const { name, answer, may, stamp, ...rest } = g, n = text(400)(name);
    out[k] = { ...others(rest), ...(n && { name: n }), ...(ANSWERS.includes(answer) && { answer }), ...(may === true && { may }), ...(whole(0, 1e14)(stamp) && { stamp }) };
  }
  return Object.keys(out).length ? out : undefined;
}
/** Lines of iCalendar that we don't know, each a property or a whole block. */
const lines = (v) => (Array.isArray(v) ? some([...new Set(v.filter((x) => typeof x === 'string' && x && x.length < 70000))].slice(0, 500).sort(byText)) : undefined);
/** What is unknown stays. A name that would change the object itself is left out. */
function others(o) { const out = {}; for (const k of Object.keys(o)) if (k !== '__proto__' && o[k] !== undefined && o[k] !== null) out[k] = o[k]; return out; }

/** The parts of an event, in the order in which they are written. `at`, `to`, `zone` and `toZone` belong together. */
const PARTS = {
  uid: text(1000), cal: text(100), title: text(10000), at: null, to: null, zone: null, toZone: null,
  repeat: (v) => { const r = typeof v === 'string' ? readRule(v) : null; return r ? writeRule(r) : typeof v === 'string' && /^[\x20-\x7e]{1,2000}$/.test(v) ? v : undefined; },
  skip: keys, also: keys, part: one(true), place: text(10000), notes: text(200000), link: text(4000), lead: text(100), color: colour, free: one(true), secret: one('private', 'confidential'),
  remind: (v) => (Array.isArray(v) ? some([...new Set(v.filter((n) => Number.isInteger(n) && Math.abs(n) < 1e6))].slice(0, 20).sort((a, b) => a - b)) : undefined),
  by: person, guests, mine: one('yes', 'maybe', 'no', 'open'), state: one('cancelled', 'maybe'), seq: whole(1, 1e9), stamp: whole(1, 1e14), more: lines,
  others: (v) => (Array.isArray(v) ? some([...new Map(v.filter((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string').map((x) => [steady(x), x])).values()].slice(0, 100).sort((a, b) => byText(steady(a), steady(b)))) : undefined),
  changed: null,
};
const WHEN = ['at', 'to', 'zone', 'toZone'];
/** What one date of a repeating event may have of its own. `null` means that it has none, though the others do. */
const SINGLE = new Set(['title', 'place', 'notes', 'link', 'color', 'free', 'secret', 'remind', 'by', 'guests', 'mine', 'state', 'seq', 'stamp', 'more', 'others']);

/** When something is, as { at, to, zone, toZone }, or null if it can't be. `to` is only the time if it is the same day, and isn't there if nothing passes. */
function when(o) {
  const day = readDay(o.at);
  if (day !== null) { const end = readDay(o.to); return end !== null && end > day ? { at: o.at, to: o.to } : { at: o.at }; }
  const a = readWall(o.at);
  if (!a) return null;
  const zone = isZone(o.zone) ? o.zone : undefined, toZone = zone && o.toZone !== zone && isZone(o.toZone) ? o.toZone : undefined, d = o.at.slice(0, 10);
  const long = typeof o.to === 'string' && /^\d\d:\d\d~?$/.test(o.to) ? `${d}T${o.to}` : o.to, b = readWall(long);
  if (!b || (toZone ? toUtc(toZone, b.wall, b.late) < toUtc(zone, a.wall, a.late) : b.wall < a.wall && !(b.late && !a.late))) return { at: o.at, ...(zone && { zone }) };
  const flat = long === o.at && !toZone;
  return { at: o.at, ...(!flat && { to: long.slice(0, 10) === d ? long.slice(11) : long }), ...(zone && { zone }), ...(toZone && { toZone }) };
}
function single(v) {
  if (!isObject(v)) return null;
  const out = {}, w = v.at !== undefined && when(v), left = {};
  for (const k of Object.keys(PARTS)) if (SINGLE.has(k) && v[k] !== undefined) { const x = v[k] === null ? null : PARTS[k](v[k]); if (x !== undefined) out[k] = x; }
  if (w) Object.assign(out, w);
  for (const k of Object.keys(v).sort(byText)) if (!(k in PARTS)) left[k] = v[k];
  return { ...out, ...others(left) };
}
/** An event with everything in its place, or null if it isn't one. */
function cleanEvent(v) {
  const w = isObject(v) && typeof v.id === 'string' && v.id && v.id.length <= 1000 && when(v);
  if (!w) return null;
  const out = { id: v.id };
  for (const k of Object.keys(PARTS)) {
    if (WHEN.includes(k)) { if (w[k] !== undefined) out[k] = w[k]; continue; }
    if (k === 'changed') continue;
    const x = v[k] === undefined || v[k] === null ? undefined : PARTS[k](v[k]);
    if (x !== undefined) out[k] = x;
  }
  if (out.uid === out.id) delete out.uid;
  if (!out.guests && out.mine && !out.by) delete out.mine;
  const left = {};
  for (const k of Object.keys(v).sort(byText)) if (!(k in PARTS) && k !== 'id') left[k] = v[k];
  Object.assign(out, others(left));
  if (isObject(v.changed)) {
    const c = {};
    for (const k of Object.keys(v.changed).filter(isKey).sort(byText).slice(0, 20000)) { const s = single(v.changed[k]); if (!s) continue; for (const p of Object.keys(s)) if (s[p] === null && out[p] === undefined) delete s[p]; if (out.part || Object.keys(s).length) c[k] = s; }
    if (Object.keys(c).length) out.changed = c;
  }
  // Of a date that was both taken away and changed, the change counts.
  if (out.skip && out.changed) { out.skip = some(out.skip.filter((k) => !out.changed[k])); if (!out.skip) delete out.skip; }
  if (!out.repeat && !out.also && !out.part) delete out.skip;
  if (out.part && !out.changed) delete out.part;
  return out;
}
const CAL = { name: text(400), color: colour, off: one(true), order: whole(-1e9, 1e9), about: text(20000), remind: PARTS.remind, more: lines };
function cleanCal(v) {
  if (!isObject(v) || typeof v.cal !== 'string' || !v.cal || v.cal.length > 100) return null;
  const out = { cal: v.cal }, left = {};
  for (const k of Object.keys(CAL)) { const x = v[k] === undefined ? undefined : CAL[k](v[k]); if (x !== undefined) out[k] = x; }
  for (const k of Object.keys(v).sort(byText)) if (!(k in CAL) && k !== 'cal') left[k] = v[k];
  return { ...out, ...others(left) };
}
/** What somebody has chosen for the whole file. If it isn't there, the page does what is usual where the browser is from. */
const HEAD = {
  home: text(100), first: whole(0, 6), clock: one(12, 24), work: (v) => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0 && n <= DAY) && v[0] < v[1] ? v : undefined),
  days: (v) => (Array.isArray(v) && v.every((n) => Number.isInteger(n) && n >= 0 && n <= 6) ? [...new Set(v)].sort() : undefined), weeks: one(true), zone: (v) => (isZone(v) ? v : undefined), beside: (v) => (isZone(v) ? v : undefined),
  long: whole(5, DAY), remind: (v) => (Array.isArray(v) && !v.length ? v : PARTS.remind(v)),
};
function cleanHead(v) {
  const out = { alcal: VERSION }, left = {}, seen = {};
  for (const k of Object.keys(HEAD)) { const x = v[k] === undefined ? undefined : HEAD[k](v[k]); if (x !== undefined) out[k] = x; }
  for (const k of Object.keys(v).sort(byText)) if (!(k in HEAD) && k !== 'alcal' && k !== 'seen') left[k] = v[k];
  Object.assign(out, others(left));
  if (isObject(v.seen)) for (const k of Object.keys(v.seen).sort(byText).slice(-NAMES)) if (/^\d{8}[a-z0-9]{1,20}$/.test(k) && Number.isSafeInteger(v.seen[k]) && v.seen[k] > 0) seen[k] = v.seen[k];
  if (Object.keys(seen).length) out.seen = seen;
  return out;
}

// ---- reading and writing ----------------------------------------------------------------------------------------------------------------------

const written = new WeakMap();
/** A thing as its line. Nothing is ever changed in place, so a line stays right as long as the thing is there. */
function lineOf(o) { let s = written.get(o); if (s === undefined) written.set(o, (s = JSON.stringify(o, (k, v) => (isObject(v) && !(k in ORDERED) ? sorted(v) : v)))); return s; }
const ORDERED = { '': 1, changed: 1 };
function sorted(o) { const out = {}; for (const k of Object.keys(o).sort(byText)) out[k] = o[k]; return out; }

/** Nothing sensible is nested this deep, and something that is could exhaust the stack. */
function deep(s) {
  let n = 0;
  if (s.length < 200) return false;
  for (let i = 0, quoted = false; i < s.length; i++) { const c = s.charCodeAt(i); if (quoted) { if (c === 92) i++; else if (c === 34) quoted = false; } else if (c === 34) quoted = true; else if (c === 91 || c === 123) { if (++n > 40) return true; } else if (c === 93 || c === 125) n--; }
  return false;
}
const empty = () => ({ head: { alcal: VERSION }, cals: new Map(), events: new Map(), odd: [] });
/** { head, cals, events, odd }. Fails with something to show if the file is damaged. */
function read(bytes) {
  if (bytes.length > MOST) throw new Error('This calendar is too large to be opened.');
  let all;
  try { all = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split('\n'); } catch { throw new Error('This isn’t a calendar, or it is damaged.'); }
  const parse = (s) => { let v; try { v = deep(s) ? null : JSON.parse(s); } catch { v = null; } if (!isObject(v)) throw new Error('This calendar is damaged.'); return v; };
  if (all.length < 2 || all.pop() !== '') throw new Error(all.length && all[0].startsWith('{"alcal"') ? 'This calendar is cut off.' : 'This isn’t a calendar, or it is damaged.');
  const top = parse(all[0]);
  if (!Number.isInteger(top.alcal) || top.alcal < 1) throw new Error('This isn’t a calendar.');
  if (top.alcal > VERSION) throw new Error('This calendar is from a newer version of the program. It is left as it is.');
  const d = { ...empty(), head: cleanHead(top) }, odd = new Set();
  for (let i = 1; i < all.length; i++) {
    const v = parse(all[i]), cal = v.cal !== undefined && v.id === undefined && cleanCal(v), ev = !cal && cleanEvent(v);
    if (cal) d.cals.set(cal.cal, cal); else if (ev) d.events.set(ev.id, ev); else odd.add(steady(v));
  }
  d.odd = [...odd].sort(byText);
  return d;
}
function write(d) {
  const by = (m) => [...m.keys()].sort(byText).map((k) => lineOf(m.get(k)));
  return encoder.encode([lineOf(d.head), ...by(d.cals), ...by(d.events), ...d.odd, ''].join('\n'));
}
const FIRST = { cal: 'home', name: 'My calendar', color: 'green' };
const blank = () => write({ ...empty(), cals: new Map([['home', FIRST]]) });

// ---- two versions become one ------------------------------------------------------------------------------------------------------------------------
//
// Every part of an event is merged by itself. If both sides changed the same part, the one whose text is greater is shown, as every computer can tell
// that without asking, and what somebody typed on the other side is kept in `others`.

/** One part. `both(shown, other)` hears about it if both sides changed it. */
function three(b, o, t, both) {
  if (same(o, t) || same(t, b)) return o;
  if (same(o, b)) return t;
  if (o === undefined) return t; // changed on one side and taken away on the other, so it stays
  if (t === undefined) return o;
  const [x, y] = steady(o) > steady(t) ? [o, t] : [t, o];
  return both ? both(x, y) : x;
}
function sets(b = [], o = [], t = []) {
  const f = (l) => new Map(l.map((x) => [steady(x), x])), B = f(b), O = f(o), T = f(t), out = [];
  for (const [k, x] of new Map([...O, ...T])) if ((O.has(k) && T.has(k)) || !B.has(k)) out.push(x);
  return some(out);
}
/** Two texts in one, unless one has the other in it already. */
const joined = (x, y) => (x.includes(y) ? x : y.includes(x) ? y : `${x}\n\n${y}`);
const TYPED = new Set(['title', 'place', 'link', 'repeat', 'when']);
const whenOf = (o) => { if (!o || o.at === undefined) return undefined; const w = {}; for (const k of WHEN) if (o[k] !== undefined) w[k] = o[k]; return w; };

function people(b = {}, o = {}, t = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(o), ...Object.keys(t)])) {
    const p = b[k], x = o[k], y = t[k];
    if (x && y) { const g = {}; for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) { if (f === 'answer' || f === 'stamp') continue; const v = three(p?.[f], x[f], y[f]); if (v !== undefined) g[f] = v; } const a = said(p, x, y); if (a.answer) g.answer = a.answer; if (a.stamp) g.stamp = a.stamp; out[k] = g; }
    else if (!p || !same(x || y, p)) out[k] = x || y;
  }
  return Object.keys(out).length ? out : undefined;
}
/** An answer and when it was given belong together, and the later one counts. */
function said(p, x, y) {
  const f = (g) => g && { ...(g.answer && { answer: g.answer }), ...(g.stamp && { stamp: g.stamp }) }, a = f(x), b = f(y);
  if (same(a, b) || same(b, f(p))) return a;
  if (same(a, f(p))) return b;
  const [i, j] = [a.stamp || 0, b.stamp || 0];
  return i !== j ? (i > j ? a : b) : steady(a) > steady(b) ? a : b;
}
/** The parts of an event, or of one date of it. */
function parts(b, o, t) {
  const p = b || {}, out = {}, left = sets(p.others, o.others, t.others) || [];
  const both = (k) => (x, y) => { if (y !== null && TYPED.has(k)) left.push([k, y]); return x; };
  const w = three(whenOf(p), whenOf(o), whenOf(t), both('when'));
  if (w) Object.assign(out, w);
  for (const k of new Set([...Object.keys(o), ...Object.keys(t)])) {
    if (WHEN.includes(k) || k === 'others' || k === 'changed' || k === 'id') continue;
    const x = o[k], y = t[k], z = p[k];
    const v = ['skip', 'also', 'remind', 'more'].includes(k) && x !== null && y !== null ? sets(z || [], x || [], y || []) : k === 'guests' && x !== null && y !== null ? people(z || {}, x, y)
      : k === 'seq' || k === 'stamp' ? Math.max(x || 0, y || 0) || undefined : three(z, x, y, k === 'notes' ? (u, v) => (u === null || v === null ? u ?? v : joined(u, v)) : both(k));
    if (v !== undefined) out[k] = v;
  }
  if (left.length) out.others = left;
  return out;
}
function mergeEvent(b, o, t) {
  if (same(o, t)) return o;
  if (b && lineOf(t) === lineOf(b)) return o;
  if (b && lineOf(o) === lineOf(b)) return t;
  const out = { id: o.id, ...parts(b, o, t) }, [B, O, T] = [b, o, t].map((x) => x?.changed || {}), changed = {};
  for (const k of new Set([...Object.keys(O), ...Object.keys(T)])) {
    if (O[k] && T[k]) changed[k] = parts(B[k], O[k], T[k]);
    else if (!B[k] || !same(O[k] || T[k], B[k])) changed[k] = O[k] || T[k];
  }
  out.changed = changed;
  // One side took a date away that the other side only left as it was.
  return cleanEvent(out);
}
/** Things with names. One that a side took away stays if the other side changed it. */
function things(b, o, t, merge) {
  const out = new Map();
  for (const k of new Set([...o.keys(), ...t.keys()])) {
    const p = b.get(k), x = o.get(k), y = t.get(k);
    if (x && y) out.set(k, merge(p, x, y)); else if (!p || lineOf(x || y) !== lineOf(p)) out.set(k, x || y);
  }
  return out;
}
const simple = (clean, id) => (b, o, t) => { const out = { [id]: o[id] }; for (const k of new Set([...Object.keys(o), ...Object.keys(t)])) if (k !== id) { const v = three(b?.[k], o[k], t[k]); if (v !== undefined) out[k] = v; } return clean(out); };
const mergeCal = simple(cleanCal, 'cal');
/** All of it, given what both were made from. */
function mergeAll(b, o, t) {
  const events = things(b.events, o.events, t.events, mergeEvent), cals = things(b.cals, o.cals, t.cals, mergeCal), head = { ...simple((x) => x, 'alcal')({ ...b.head, seen: undefined }, { ...o.head, seen: undefined }, { ...t.head, seen: undefined }), seen: more(o, t) };
  // A calendar that one side took away comes back if something in it stays.
  for (const e of events.values()) if (e.cal && !cals.has(e.cal)) { const c = o.cals.get(e.cal) || t.cals.get(e.cal); if (c) cals.set(e.cal, c); }
  if (!cals.size) for (const d of [o, t]) for (const [k, c] of d.cals) cals.set(k, c);
  return { head: cleanHead(head), cals, events, odd: (sets(b.odd, o.odd, t.odd) || []).sort(byText) };
}

// Two people who both have the file open take in each other's edits, so the version that Drive takes for the common one may be older than what both know. For that,
// each opening of the file has a random name in `seen`, with how often it has saved something new. The newest version that both sides contain is then found by itself.

const seenOf = (d) => d.head.seen || {};
/** Whether everything that `a` knows is also in `b`. */
const under = (a, b) => Object.entries(a).every(([k, n]) => (b[k] || 0) >= n);
function more(o, t) { const out = { ...seenOf(o) }; for (const [k, n] of Object.entries(seenOf(t))) out[k] = Math.max(out[k] || 0, n); return Object.keys(out).length ? out : undefined; }
const total = (s) => Object.values(s).reduce((a, n) => a + n, 0);
/** What two versions have in common, among those that were kept. If several fit and none has the others in it, they are put together first. */
function common(had, o, t, level = 0) {
  const fits = had.filter((d) => under(seenOf(d), o) && under(seenOf(d), t)).map((d) => [total(seenOf(d)), d]).sort((a, b) => b[0] - a[0]), top = [];
  for (const [, d] of fits) if (!top.some((x) => under(seenOf(d), seenOf(x)))) top.push(d);
  if (!top.length) return had[0] || empty();
  top.sort((a, b) => byText(steady(seenOf(a)), steady(seenOf(b))));
  return top.reduce((a, b) => (level > 6 ? a : mergeAll(common(had, seenOf(a), seenOf(b), level + 1), a, b)));
}
function meet(had, o, t) {
  const a = under(seenOf(o), seenOf(t)), b = under(seenOf(t), seenOf(o));
  if (a !== b) {
    const less = a ? o : t, marks = steady(seenOf(less)), like = had.filter((d) => steady(seenOf(d)) === marks);
    // One of them has taken in all of the other, unless something changed that one without a mark.
    if (!like.length || like.some((d) => equal(write(d), write(less)))) return a ? t : o;
    return mergeAll(like[0], o, t);
  }
  return mergeAll(a && b ? had[0] || empty() : common(had, seenOf(o), seenOf(t)), o, t);
}
const equal = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const asBytes = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x || 0));

/** The bytes with the edits of both. `before` are older versions, the oldest first. */
function merge(base, one, other, before = []) {
  [base, one, other] = [base, one, other].map(asBytes);
  if (equal(one, other) || equal(other, base)) return one;
  if (equal(one, base)) return other;
  const [o, t] = [one, other].map(read), had = [];
  for (const x of [...before.map(asBytes), base]) if (x.length) { try { had.push(read(x)); } catch {} } // an old one that is damaged can't stop the two that aren't
  const b = base.length ? had.at(-1) : empty(), plain = under(seenOf(b), seenOf(o)) && under(seenOf(b), seenOf(t));
  return write(meet(plain ? [b, ...had] : had.length ? had : [b], o, t));
}
/** Whether both sides know something that `base` doesn't. */
merge.wants = (base, one, other) => {
  try { const [b, o, t] = [base, one, other].map((x) => seenOf(read(asBytes(x)))); return Object.keys(o).some((k) => Math.min(o[k], t[k] || 0) > (b[k] || 0)); } catch { return false; }
};
/** Writes down that a window saved something new. */
function stamped(d, name) {
  const seen = { ...seenOf(d) }; seen[name] = (seen[name] || 0) + 1;
  const names = Object.keys(seen).sort(byText);
  for (const n of names.slice(0, Math.max(0, names.length - NAMES))) if (n !== name) delete seen[n]; // the oldest go first, as a name begins with its day
  return { ...d, head: cleanHead({ ...d.head, seen }) };
}
const windowName = () => dayText(div(Date.now() / 864e5)).replace(/-/g, '') + tag(5);

// ---- small helpers for the rest -------------------------------------------------------------------------------------------------------------------------

/** Puts parts into an event, or takes them out if they are undefined, and gives a new one. */
const edit = (e, change) => cleanEvent({ ...e, ...change });
/** `when` for whole days, the last one included. */
const forDays = (from, to = from) => when({ at: dayText(from), to: dayText(to) });
/** `when` for wall times. */
const forTimes = (from, to, zone, toZone, late, toLate) => when({ at: wallText(from, late), to: wallText(to, toLate), zone, toZone });

Object.assign(Calendar, {
  ending: 'alcal', VERSION, COLOURS, WHEN, PARTS, readFile: read, writeFile: write, blank, merge, cleanEvent, cleanCal, cleanHead, cleanWhen: when, whenOf, address, steady, sameValue: same, lineOf, editEvent: edit, forDays, forTimes, stamped, windowName,
  merging: { mergeEvent, mergeAll, meet, seenOf, under, empty }, equalBytes: equal, clockText, modDay: (w) => mod(w, DAY), SINGLE,
});
if (typeof module !== 'undefined') module.exports = Calendar;
})();
