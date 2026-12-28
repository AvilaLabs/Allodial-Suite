// People who are likely the same, and making one out of them without losing anything. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, S = C.finding, { KINDS, PARTS } = F;
const J = JSON.stringify;

const nameWords = (p) => S.fold(F.isEast(p.name.last) ? F.composed({ ...p.name, prefix: '', suffix: '' }) : [p.name.first, p.name.middle, p.name.last].filter(Boolean).join(' ') || p.name.as || '').split(/[\s.,'’-]+/).filter(Boolean);
const mailKey = (s) => S.fold(s.trim()).replace(/^mailto:/, '');
/** If two words differ by at most one letter that is missing, added, changed or swapped. */
function close(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** How two names go together: 2 if they are the same, 1 if they could be, 0 if not. */
function names(a, b) {
  const [x, y] = [a, b].map(nameWords);
  if (!x.length || !y.length) { const nick = S.fold(a.name.nick || '') || S.fold(b.name.nick || ''), other = x.length ? x : y; return !nick || other.includes(nick) || (a.name.nick && b.name.nick && S.fold(a.name.nick) === S.fold(b.name.nick)) ? 1 : 0; }
  if ([...x].sort().join(' ') === [...y].sort().join(' ')) return x.length > 1 ? 2 : 1;
  const [few, many] = x.length <= y.length ? [x, y] : [y, x], left = [...many];
  const fits = few.every((w) => { const i = left.findIndex((v) => close(v, w) || (w.length === 1 && v.startsWith(w)) || (v.length === 1 && w.startsWith(v))); return i >= 0 && left.splice(i, 1); });
  if (fits) return 1;
  const nick = (p, l) => p.name.nick && l.includes(S.fold(p.name.nick));
  return nick(a, y) || nick(b, x) ? 1 : 0;
}
/** If something says that these are two people, for example another birthday. */
function apart(a, b) {
  const born = (p) => p.date.filter((d) => S.fold(d.label) === 'birthday').map((d) => F.dateOf(d.value)).filter(Boolean), [x, y] = [a, b].map(born);
  if (x.length && y.length && !x.some((s) => y.some((t) => s.m === t.m && s.d === t.d && (!s.y || !t.y || s.y === t.y)))) return true;
  const young = (p) => /^(jr|junior|ii|iii|iv)\b/i.test(p.name.suffix || ''), old = (p) => /^(sr|senior)\b/i.test(p.name.suffix || '');
  return (young(a) && old(b)) || (old(a) && young(b));
}

/** Groups of people who are likely the same: [{ people, why }]. `why` says it in words. */
function find(book) {
  const all = [...book.people.values()].filter((p) => !p.gone), by = new Map(), not = new Set(book.apart.map((x) => x.join(' '))), links = [];
  const put = (k, p) => { const l = by.get(k); if (!l) by.set(k, [p]); else if (l[l.length - 1] !== p) l.push(p); };
  for (const p of all) {
    for (const m of p.mail) if (m.value.includes('@')) put(`m ${mailKey(m.value)}`, p);
    for (const t of p.tel) { const n = S.number(t.value); if (n.digits.length >= 7) put(`t ${n.digits.slice(-7)}`, p); }
    const w = nameWords(p); if (w.length > 1) put(`n ${[...w].sort().join(' ')}`, p);
    if (F.isCompany(p)) put(`c ${S.fold(p.work[0].value.company)}`, p);
  }
  const seen = new Set();
  for (const [k, l] of by) {
    if (l.length < 2 || l.length > 60) continue; // so many with one number is a switchboard and not a person
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const [a, b] = l[i].id < l[j].id ? [l[i], l[j]] : [l[j], l[i]], id = `${a.id} ${b.id}`;
      if (not.has(id)) continue;
      if (seen.has(id)) { if (k[0] !== 't' || a.tel.some((x) => b.tel.some((y) => S.sameNumber(x.value, y.value)))) links.push([a, b, k[0]]); continue; }
      if (k[0] === 't' && !a.tel.some((x) => b.tel.some((y) => S.sameNumber(x.value, y.value)))) continue;
      if (apart(a, b)) continue;
      const n = names(a, b), company = F.isCompany(a) !== F.isCompany(b); // a person and their company often share a number
      if ((k[0] === 'm' || k[0] === 't') && (!n || company)) continue;
      seen.add(id); links.push([a, b, k[0]]);
    }
  }
  const root = new Map(), top = (id) => { while (root.has(id)) id = root.get(id); return id; }, why = new Map();
  for (const [a, b] of links) { const [x, y] = [top(a.id), top(b.id)]; if (x !== y) root.set(y, x); }
  const groups = new Map();
  for (const [a, b, k] of links) { const id = top(a.id), g = groups.get(id) || new Map(); groups.set(id, g.set(a.id, a).set(b.id, b)); why.set(id, (why.get(id) || new Set()).add(k)); }
  const WORDS = { n: 'the same name', m: 'the same email address', t: 'the same phone number', c: 'the same company' };
  return [...groups].map(([id, g]) => ({ people: [...g.values()].sort((a, b) => weight(b) - weight(a) || F.order(a.id, b.id)), why: ['n', 'm', 't', 'c'].filter((k) => why.get(id).has(k)).map((k) => WORDS[k]).join(' and ') })).sort((a, b) => S.usual().compare(F.nameOf(a.people[0]), F.nameOf(b.people[0])) || F.order(a.people[0].id, b.people[0].id));
}
const weight = (p) => Object.keys(p.name).length * 2 + KINDS.reduce((n, k) => n + p[k].length, 0) + (p.pics.length ? 3 : 0) + (p.star ? 2 : 0) + (p.note ? 1 : 0);

/** What makes two values the same thing. */
function valueKey(kind, v) {
  if (kind === 'tel') { const n = S.number(v); return n.digits ? n : S.fold(v); }
  if (kind === 'mail') return mailKey(v);
  if (kind === 'web') return S.fold(v.trim()).replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');
  if (PARTS[kind]) return J(Object.entries(v).filter(([k]) => k !== 'cc').map(([k, s]) => [k, typeof s === 'string' ? S.fold(s).replace(/[\s.,]+/g, ' ').trim() : s]).sort());
  return S.fold(v).trim();
}
const VAGUE = new Set(['', 'other']);
/** If the parts of one are all in the other, as in a town alone and a whole address. */
const within = (a, b) => Object.entries(a).every(([k, v]) => k === 'cc' || (b[k] !== undefined && S.fold(String(b[k])) === S.fold(String(v))));

/** `one` with everything that `two` has. What is there already isn't there twice, and what says something else is kept beside it. */
function join(one, two) {
  const o = { ...one, name: { ...one.name } }, had = (p, s) => { const w = S.fold(`${F.nameOf(p)} ${p.name.first || ''} ${p.name.middle || ''} ${p.name.last || ''}`).split(/[\s.,]+/); return S.fold(s).split(/[\s.,]+/).filter(Boolean).every((x) => w.includes(x)); };
  const own = [];
  // A longer name that has all of the shorter one takes its place, so Ana Ruiz and Ana María Ruiz become Ana María Ruiz.
  const swap = F.hasName(two) && !F.hasName(one), [from, more] = swap ? [two, one] : [one, two];
  if (swap) o.name = { ...two.name };
  for (const k of F.NAME) {
    const [a, b] = [from.name[k], more.name[k]];
    if (!b || a === b || k === 'order') continue;
    if (!a) { if (k === 'first' || k === 'last' ? !had(from, b) : true) o.name[k] = b; continue; }
    if (S.fold(a) === S.fold(b)) { if (/[^\x00-\x7f]/.test(b) && !/[^\x00-\x7f]/.test(a)) { o.name[k] = b; own.push(a); } else own.push(b); continue; }
    if (k === 'nick') { o.name.nick = [...new Set([...a.split(', '), ...b.split(', ')])].join(', '); continue; }
    if ((k === 'first' || k === 'last' || k === 'middle') && had(o, b)) continue;
    own.push(['first', 'middle', 'last', 'as'].includes(k) ? (k === 'as' ? b : F.composed(more.name)) : b);
  }
  for (const s of new Set(own)) if (s !== F.nameOf(o) && !one.own.some((x) => x.value === s)) (o.own = [...o.own, F.item('own', 'also called', s)]);
  for (const kind of KINDS) {
    const list = [...o[kind]];
    for (const x of two[kind]) {
      const k = valueKey(kind, x.value), i = list.findIndex((y) => { const q = valueKey(kind, y.value); return typeof k === 'object' && typeof q === 'object' ? S.sameNumber(k, q) : J(q) === J(k) || (PARTS[kind] && (within(x.value, y.value) || within(y.value, x.value))); });
      if (i < 0) { list.push(list.some((y) => y.id === x.id) ? { ...x, id: F.itemId() } : x); continue; }
      const y = list[i];
      if (['own', 'date', 'rel', 'chat'].includes(kind) && S.fold(x.label) !== S.fold(y.label) && !VAGUE.has(x.label) && !VAGUE.has(y.label)) { list.push({ ...x, id: F.itemId() }); continue; }
      const { id: _, label, value: v, ...more } = x, better = PARTS[kind] ? (within(y.value, v) ? { ...y.value, ...v } : { ...v, ...y.value }) : kind === 'tel' && S.number(v).all && !S.number(y.value).all ? v : y.value;
      const known = C.LABELS?.[kind]?.includes(label), was = C.LABELS?.[kind]?.includes(y.label);
      list[i] = { ...more, ...y, label: VAGUE.has(y.label) ? label || y.label : !VAGUE.has(label) && !known && !was && label !== y.label ? `${y.label} / ${label}` : !known && was && label ? label : y.label, value: better };
    }
    o[kind] = list;
  }
  o.note = !two.note || one.note.includes(two.note) ? one.note : !one.note || two.note.includes(one.note) ? two.note : `${one.note}\n\n${two.note}`;
  o.labels = [...one.labels, ...two.labels]; o.star = one.star || two.star;
  o.pics = [...one.pics, ...two.pics]; o.also = [...one.also, ...two.also];
  o.vcard = [...one.vcard, ...two.vcard.map((s) => s.replace(/^UID(?=[;:])/i, one.vcard.some((l) => /^UID[;:]/i.test(l)) ? 'X-FORMER-UID' : 'UID'))];
  o.more = { ...two.more, ...one.more }; o.gone = o.into = undefined;
  return F.person(o);
}
const joinAll = (people) => people.reduce(join);

C.same = { find, join: joinAll, names, valueKey, within, weight };
})();
