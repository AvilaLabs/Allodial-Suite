// What Drive and other programs ask for: other files in and out, the small picture, the words for searching, and finding somebody for
// a mail or a letter. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, S = C.finding, V = C.vcard, X = C.csv;
const SIZE = 192;

/** Cuts a picture to a square and makes it small, as every save stores the whole book. Null if it can't be read. */
async function small(pic, place) {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return pic.data.length < 150000 ? pic : null;
  let image;
  try { image = await createImageBitmap(new Blob([pic.data], { type: pic.type })); } catch { return null; }
  try {
    const { width: w, height: h } = image, side = Math.min(w, h);
    if (!side || w * h > 2e8) return null;
    const p = place || { x: (w - side) / 2, y: Math.max(0, (h - side) * 0.35), side }; // faces are rarely in the lower half
    if (!place && w === h && side <= SIZE && pic.type === 'image/jpeg' && pic.data.length < 16000) return pic;
    const to = Math.min(SIZE, Math.max(48, Math.round(p.side))), c = new OffscreenCanvas(to, to), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, to, to); g.imageSmoothingQuality = 'high'; g.drawImage(image, p.x, p.y, p.side, p.side, 0, 0, to, to);
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })).arrayBuffer());
    return { type: 'image/jpeg', data: b };
  } catch { return null; } finally { image.close(); }
}

/** What a person says, without the ids, to see if somebody is there already just like that. */
function saying(p, labels) { const o = JSON.parse(F.lineOf(p)); delete o.id; for (const k of F.KINDS) if (o[k]) o[k] = o[k].map((x) => [x[1], x[2], x[3]]); o.labels = [...labels].sort(); o.vcard = p.vcard.filter((l) => !/^(?:X-FORMER-)?UID[;:]/i.test(l)); delete o.pics; return JSON.stringify(o); }
/** People from a file, ready to be put into a book: { people: [person], labels: [label], same } and what is to be said about them. */
function ready(book, found) {
  const by = new Map([...book.labels.values()].map((l) => [l.name.toLowerCase(), l])), labels = [], name = (id) => book.labels.get(id)?.name || '', here = new Set(), people = [];
  for (const p of book.people.values()) if (!p.gone) here.add(saying(p, p.labels.map(name)));
  let same = 0;
  for (const { person, labels: names } of found.people) {
    const own = [...new Set(names.map((n) => F.line(n, F.LIMIT.label).trim()).filter(Boolean))], k = saying(person, own);
    if (here.has(k)) { same++; continue; }
    here.add(k);
    const ids = own.map((n) => { let l = by.get(n.toLowerCase()); if (!l) { l = { id: F.itemId(), name: n }; by.set(n.toLowerCase(), l); labels.push(l); } return l.id; });
    people.push(ids.length ? F.with(person, { labels: ids }) : person);
  }
  return { people, labels, same, said: said(found, people.length, same) };
}
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
/** What came in and what didn't, in sentences. The first is the most important one. */
function said(found, came, same) {
  const l = [`${came ? count(came, 'person', 'people') : 'Nobody'} came in${found.all > came ? `, out of ${found.all.toLocaleString('en')} in the file` : ''}.`];
  if (same) l.push(`${same === 1 ? 'One was' : `${same.toLocaleString('en')} were`} there already, just like that, and ${same === 1 ? 'was' : 'were'} left out.`);
  return [...l, ...found.problems];
}
/** A new book with everybody from a file. What there is to say is shown when it is opened for the first time. */
function fresh(found, name) {
  const book = F.make(), r = ready(book, found);
  for (const p of r.people) book.people.set(p.id, p);
  for (const l of r.labels) book.labels.set(l.id, l);
  book.came = { from: F.line(String(name || ''), 200), said: r.said.slice(0, 20) };
  return F.write(book);
}
const imports = {
  vcf: async (bytes, name) => fresh(await V.read(bytes, { small }), name),
  csv: async (bytes, name) => fresh(X.people(X.look(bytes)), name),
};
imports.vcard = imports.vcf; imports.tsv = imports.csv;
const KIND = { vcf: 'text/vcard;charset=utf-8', csv: 'text/csv;charset=utf-8' };
const exports = {
  vcf: async (bytes) => new Blob([V.write(F.read(bytes))], { type: KIND.vcf }),
  vcf4: async (bytes) => new Blob([V.write(F.read(bytes), { version: 4 })], { type: KIND.vcf }),
  csv: async (bytes) => new Blob(['\ufeff', X.write(F.read(bytes)).text], { type: KIND.csv }),
};

const alive = (book) => [...book.people.values()].filter((p) => !p.gone);
function preview(bytes) {
  const book = F.read(bytes), all = S.usual().arrange(alive(book), book.sort);
  return { title: all.length ? count(all.length, 'person', 'people') : 'Nobody yet', paras: all.slice(0, 14).map((x) => F.nameOf(x.p).slice(0, 60) || 'No name') };
}
/** Every word of a person that somebody could look for. */
function wordsOf(p) {
  const n = p.name, out = [F.nameOf(p), ...F.NAME.filter((k) => k !== 'order' && n[k]).map((k) => n[k])];
  for (const k of F.KINDS) for (const x of p[k]) { out.push(S.said(k, x.value)); if (k === 'tel') { const d = S.number(x.value).digits; if (d && d !== x.value) out.push(d); } }
  if (p.note) out.push(p.note); for (const a of p.also) out.push(a[1]);
  return [...new Set(out)].filter(Boolean).join('\n');
}
function text(bytes) { const book = F.read(bytes); return [...alive(book).map(wordsOf), ...[...book.labels.values()].map((l) => l.name)].join('\n'); }

/** What another program gets to know about somebody. */
const brief = (p) => ({ id: p.id, name: F.nameOf(p), company: p.work[0]?.value.company || '', emails: p.mail.map((m) => ({ label: m.label, address: m.value })), phones: p.tel.map((t) => ({ label: t.label, number: t.value })), addresses: p.addr.map((a) => ({ label: a.label, lines: F.addressLines(a.value) })), favourite: !!p.star });
/**
 * Looks people up in one or more books, given as their bytes. The books are read once, and nothing in them is changed.
 *   const look = Contacts.lookup(bytes);
 *   look.find('an ru', { limit: 8, has: 'email' })   the best matches first, each as { id, name, company, emails, phones, ... }
 *   look.emails('an')                                what to offer in a line for addresses, as { name, address, label, id }
 *   look.byEmail(address), look.byPhone(number)      who that is, or null
 */
function lookup(...books) {
  const all = S.usual().arrange(books.flat().flatMap((b) => alive(b instanceof Uint8Array ? F.read(b) : b))).map((x) => x.p), mails = new Map(), phones = new Map();
  for (const p of all) { for (const m of p.mail) { const k = C.same.valueKey('mail', m.value); if (!mails.has(k)) mails.set(k, p); } for (const t of p.tel) { const n = S.number(t.value), k = n.digits.slice(-7); if (k) phones.set(k, [...(phones.get(k) || []), [n, p]]); } }
  const HAS = { email: 'mail', phone: 'tel', address: 'addr' };
  const find = (q, { limit = 10, has } = {}) => { const pool = has ? all.filter((p) => p[HAS[has] || has]?.length) : all; return (String(q).trim() ? S.search(pool, q) : [...pool].sort((a, b) => (b.star || 0) - (a.star || 0))).slice(0, limit); };
  return {
    find: (q, o) => find(q, o).map(brief),
    emails(q, { limit = 10 } = {}) {
      const w = S.query(q).words, out = [];
      for (const p of find(q, { limit: limit * 3, has: 'email' })) { const hit = p.mail.filter((m) => w.some((x) => S.fold(m.value).startsWith(x))); for (const m of hit.length ? [...hit, ...p.mail.filter((m) => !hit.includes(m))] : p.mail) out.push({ id: p.id, name: F.nameOf(p), address: m.value, label: m.label }); }
      return out.slice(0, limit);
    },
    byEmail: (a) => { const p = mails.get(C.same.valueKey('mail', String(a))); return p ? brief(p) : null; },
    byPhone: (t) => { const n = S.number(t), hit = (phones.get(n.digits.slice(-7)) || []).find(([m]) => S.sameNumber(m, n)); return hit ? brief(hit[1]) : null; },
    get: (id) => { const p = all.find((x) => x.id === id); return p ? brief(p) : null; },
    get size() { return all.length; },
  };
}

// ---- days that come round ------------------------------------------------------------------------------------------------

/** The next time that every date comes round, the nearest first: [{ p, label, m, d, days, turns, on }]. `on` is a day in this or the next year. */
function upcoming(people, today = new Date()) {
  const y = today.getFullYear(), now = Date.UTC(y, today.getMonth(), today.getDate()), out = [];
  for (const p of people) for (const x of p.date) {
    const d = F.dateOf(x.value);
    if (!d?.m || !d.d) continue;
    const day = (yy) => { const t = Date.UTC(yy, d.m - 1, d.d); return new Date(t).getUTCMonth() === d.m - 1 ? t : Date.UTC(yy, 1, 28); }; // the 29th of February is on the 28th in other years
    let yy = y, t = day(yy); if (t < now) t = day(++yy);
    if (d.y && yy < d.y) continue;
    out.push({ p, item: x, label: x.label, m: d.m, d: d.d, days: Math.round((t - now) / 864e5), turns: d.y ? yy - d.y : 0, on: t });
  }
  return out.sort((a, b) => a.days - b.days || F.order(F.nameOf(a.p), F.nameOf(b.p)) || F.order(a.p.id, b.p.id));
}
/** A card for a QR code, without what a phone has no use for and never longer than a phone reads easily. */
function forPhone(p) {
  const steps = [(q) => q, (q) => ({ ...q, web: [] }), (q) => ({ ...q, web: [], addr: q.addr.slice(0, 1) }), (q) => ({ ...q, web: [], addr: [], tel: q.tel.slice(0, 4), mail: q.mail.slice(0, 3) }), (q) => ({ ...q, web: [], addr: [], date: [], work: q.work.slice(0, 1), tel: q.tel.slice(0, 2), mail: q.mail.slice(0, 1) })];
  for (const [i, f] of steps.entries()) { const text = V.card(F.with(p, f(p)), [], { few: true }).replace(/\r\n /g, ''); if (new TextEncoder().encode(text).length <= 600 || i === steps.length - 1) return { text, less: i > 0 }; }
}

Object.assign(C, { imports, exports, preview, text, lookup });
C.given = { small, ready, count, alive, wordsOf, brief, upcoming, forPhone, saying, SIZE, KIND };
})();
