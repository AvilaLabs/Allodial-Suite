// Tables of contacts from Google, Outlook and others, in and out. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, S = C.finding, V = C.vcard;

function decode(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
/** A text cut into rows. What stands between the cells is found by looking at the first line. */
function cells(text) {
  let head = '', q = false;
  for (const c of text.slice(0, 100000)) { if (c === '"') q = !q; else if (!q && (c === '\n' || c === '\r')) { if (head.trim()) break; head = ''; } else if (!q) head += c; }
  const mark = [',', ';', '\t', '|'].map((m) => [m, head.split(m).length]).sort((a, b) => b[1] - a[1])[0][0], rows = [], n = text.length;
  let row = [], i = 0;
  while (i < n) {
    let s;
    if (text[i] === '"') {
      const parts = []; let j = i + 1;
      for (;;) { const k = text.indexOf('"', j); if (k < 0) { parts.push(text.slice(j)); i = n; break; } if (text[k + 1] === '"') { parts.push(text.slice(j, k + 1)); j = k + 2; continue; } parts.push(text.slice(j, k)); i = k + 1; break; }
      const j2 = i; while (i < n && text[i] !== mark && text[i] !== '\n' && text[i] !== '\r') i++;
      s = parts.join('') + text.slice(j2, i);
    } else { const j = i; while (i < n && text[i] !== mark && text[i] !== '\n' && text[i] !== '\r') i++; s = text.slice(j, i); }
    row.push(s);
    if (i >= n) break;
    if (text[i] === mark) { i++; if (i >= n) row.push(''); continue; }
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    rows.push(row); row = [];
    if (rows.length > F.LIMIT.people + 1) throw new Error('This table has more rows than an address book can hold.');
  }
  if (row.length) rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim()));
}

// ---- what the columns are ------------------------------------------------------------------------------------------

const simple = (s) => S.fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** What a column can be, as [name, what the reader sees, group]. A number after # says which of several it belongs to. */
const TARGETS = [
  ['skip', 'Leave out'], ['own', 'A field of its own'],
  ['name.full', 'Whole name', 'Name'], ['name.first', 'First name', 'Name'], ['name.middle', 'Middle name', 'Name'], ['name.last', 'Last name', 'Name'], ['name.prefix', 'Title before the name', 'Name'], ['name.suffix', 'After the name', 'Name'], ['name.nick', 'Nickname', 'Name'], ['name.as', 'Shown as', 'Name'], ['name.firstSound', 'First name, how it sounds', 'Name'], ['name.middleSound', 'Middle name, how it sounds', 'Name'], ['name.lastSound', 'Last name, how it sounds', 'Name'],
  ['tel', 'Phone', 'Reach'], ...C.LABELS.tel.map((l) => [`tel:${l}`, `Phone, ${l}`, 'Reach']), ['mail', 'Email', 'Reach'], ['mail:home', 'Email, home', 'Reach'], ['mail:work', 'Email, work', 'Reach'], ['web', 'Website', 'Reach'], ['chat', 'Messages', 'Reach'],
  ...['', ':home', ':work', ':other'].flatMap((l) => [['whole', 'Address'], ['street', 'Street'], ['more', 'Second line'], ['city', 'City'], ['region', 'State or region'], ['code', 'Postal code'], ['country', 'Country'], ['box', 'PO box']].map(([k, w]) => [`addr.${k}${l}`, l ? `${w}, ${l.slice(1)}` : w, 'Address'])),
  ['work.company', 'Company', 'Work'], ['work.title', 'Job title', 'Work'], ['work.department', 'Department', 'Work'], ['work.sound', 'Company, how it sounds', 'Work'],
  ['date:birthday', 'Birthday', 'More'], ['date:anniversary', 'Anniversary', 'More'], ['date', 'Date', 'More'], ['rel', 'Relation', 'More'], ['rel:spouse', 'Spouse', 'More'], ['rel:manager', 'Manager', 'More'], ['rel:assistant', 'Assistant', 'More'], ['rel:child', 'Child', 'More'], ['note', 'Note', 'More'], ['labels', 'Labels', 'More'], ['label', 'Label of the column next to it', 'More'],
];
const HEADS = new Map(), put = (to, ...names) => names.forEach((n) => HEADS.set(simple(n), to));
put('name.full', 'name', 'full name', 'display name', 'contact name', 'contact', 'e-mail display name', 'nombre completo', 'nom complet', 'nome completo', 'vollständiger name', 'anzeigename', 'volledige naam');
put('name.first', 'first name', 'given name', 'first', 'forename', 'vorname', 'prénom', 'nombre', 'nome', 'voornaam', 'imię', 'förnamn', 'fornavn');
put('name.middle', 'middle name', 'additional name', 'middle', 'weitere vornamen', 'zweiter vorname', 'deuxième prénom', 'segundo nombre', 'secondo nome');
put('name.last', 'last name', 'family name', 'surname', 'last', 'nachname', 'familienname', 'nom', 'nom de famille', 'apellidos', 'apellido', 'cognome', 'sobrenome', 'achternaam', 'nazwisko', 'efternamn', 'etternavn');
put('name.prefix', 'name prefix', 'title', 'prefix', 'anrede', 'titre', 'tratamiento', 'titolo', 'titel'); put('name.suffix', 'name suffix', 'suffix', 'suffixe', 'sufijo', 'titolo straniero'); put('name.nick', 'nickname', 'spitzname', 'surnom', 'sobrenombre', 'apodo', 'soprannome');
put('name.as', 'file as', 'speichern unter'); put('name.firstSound', 'phonetic first name', 'given name yomi', 'given yomi', 'first name yomi'); put('name.middleSound', 'phonetic middle name', 'additional name yomi'); put('name.lastSound', 'phonetic last name', 'family name yomi', 'surname yomi', 'last name yomi');
put('tel', 'phone', 'phone number', 'telephone', 'tel', 'telefon', 'telefonnummer', 'téléphone', 'teléfono', 'telefono', 'telefone', 'telefoon', 'primary phone', 'number'); put('tel:mobile', 'mobile phone', 'mobile', 'cell', 'cell phone', 'mobile number', 'mobiltelefon', 'mobil', 'handy', 'téléphone mobile', 'tél mobile', 'teléfono móvil', 'móvil', 'cellulare', 'mobiel');
put('tel:home', 'home phone', 'home phone 2', 'telefon (privat)', 'telefon privat', 'telefon (privat 2)', 'téléphone (domicile)', 'particular', 'abitazione'); put('tel:work', 'business phone', 'business phone 2', 'work phone', 'telefon geschäftlich', 'telefon (geschäftlich)', 'telefon (geschäftlich 2)', 'téléphone (bureau)', 'teléfono del trabajo', 'ufficio');
put('tel:main', 'company main phone', 'main phone', 'telefon firma', 'telefon (firma)'); put('tel:other', 'other phone', 'weiteres telefon'); put('tel:pager', 'pager'); put('tel:home fax', 'home fax', 'fax privat', 'fax (privat)'); put('tel:work fax', 'business fax', 'work fax', 'fax geschäftlich', 'fax (geschäftlich)'); put('tel#other fax', 'other fax', 'weiteres fax'); put('tel#fax', 'fax', 'telefax'); put('tel#car', 'car phone', 'autotelefon'); put('tel#callback', 'callback', 'rückmeldung'); put('tel#radio', 'radio phone', 'mobilfunk'); put('tel#telex', 'telex'); put('tel#tty', 'tty tdd phone'); put('tel#ISDN', 'isdn'); put('tel#assistant', 'assistant s phone', 'telefon assistent');
put('mail', 'e-mail address', 'email', 'e-mail', 'mail', 'email address', 'e-mail 2 address', 'e-mail 3 address', 'e-mail-adresse', 'e-mail 2: adresse', 'e-mail 3: adresse', 'adresse de messagerie', 'adresse e-mail', 'courriel', 'correo electrónico', 'dirección de correo electrónico', 'indirizzo posta elettronica', 'e-mailadres', 'primary email', 'secondary email'); put('mail:work', 'work email', 'business email'); put('mail:home', 'home email', 'personal email');
put('web', 'website', 'web page', 'personal web page', 'webseite', 'homepage', 'url', 'page web', 'página web', 'pagina web', 'web', 'site web'); put('chat', 'im address', 'imaddress');
for (const [l, words] of [['home', ['home', 'privat', 'domicile', 'particular', 'abitazione']], ['work', ['business', 'work', 'geschäftlich', 'bureau', 'del trabajo', 'ufficio']], ['other', ['other', 'weitere', 'weiterer', 'weiteres', 'autre', 'otra', 'altro']], ['', ['']]]) for (const w of words) {
  put(`addr.street:${l}`, `${w} street`, `straße ${w}`, `strasse ${w}`, `rue (${w})`, `calle ${w}`, `via (${w})`, `${w} street address`); put(`addr.more:${l}`, `${w} street 2`, `${w} street 3`, `straße ${w} 2`, `straße ${w} 3`, `${w} address 2`); put(`addr.city:${l}`, `${w} city`, `ort ${w}`, `ville (${w})`, `ciudad ${w}`, `città (${w})`, `${w} town`); put(`addr.region:${l}`, `${w} state`, `region ${w}`, `bundesland ${w}`, `bundesland/kanton ${w}`, `${w} region`, `dép/région (${w})`, `provincia o estado ${w}`, `${w} province`, `${w} county`); put(`addr.code:${l}`, `${w} postal code`, `${w} zip`, `${w} zip code`, `${w} postcode`, `postleitzahl ${w}`, `plz ${w}`, `code postal (${w})`, `código postal ${w}`, `cap (${w})`); put(`addr.country:${l}`, `${w} country/region`, `${w} country`, `land/region ${w}`, `land ${w}`, `pays/région (${w})`, `país o región ${w}`, `paese (${w})`); put(`addr.box:${l}`, `${w} address po box`, `${w} po box`, `postfach ${w}`); put(`addr.whole:${l}`, `${w} address`, `adresse ${w}`, `dirección ${w}`);
}
put('work.company', 'company', 'organization', 'organisation', 'organization name', 'firma', 'société', 'empresa', 'compañía', 'azienda', 'società', 'bedrijf', 'employer'); put('work.title', 'job title', 'organization title', 'position', 'role', 'occupation', 'beruf', 'fonction', 'puesto', 'cargo', 'posizione', 'functie'); put('work.department', 'department', 'organization department', 'abteilung', 'service', 'departamento', 'reparto', 'afdeling'); put('work.sound', 'company yomi', 'organization yomi name');
put('date:birthday', 'birthday', 'birth date', 'date of birth', 'geburtstag', 'geburtsdatum', 'anniversaire', 'date de naissance', 'cumpleaños', 'fecha de nacimiento', 'compleanno', 'data di nascita', 'aniversário', 'verjaardag'); put('date:anniversary', 'anniversary', 'jahrestag', 'aniversario', 'anniversario');
put('rel:spouse', 'spouse', 'partner', 'ehepartner', 'ehegatte/partner', 'conjoint(e)', 'cónyuge', 'coniuge'); put('rel:manager', "manager's name", 'managers name', 'manager', 'name des/der vorgesetzten'); put('rel:assistant', "assistant's name", 'assistants name', 'assistant', 'name assistent'); put('rel:child', 'children', 'kinder', 'enfants', 'hijos', 'figli'); put('rel#referred by', 'referred by', 'empfohlen von');
put('note', 'notes', 'note', 'notizen', 'remarques', 'notas', 'annotazioni', 'comments', 'bemerkungen', 'opmerkingen'); put('labels', 'labels', 'group membership', 'categories', 'groups', 'tags', 'kategorien', 'catégories', 'categorías', 'categorie');
// What Outlook writes for every contact and nobody typed.
put('skip', 'photo', 'e-mail type', 'e-mail 2 type', 'e-mail 3 type', 'e-mail 2 display name', 'e-mail 3 display name', 'priority', 'private', 'sensitivity', 'initials', 'e-mail-typ', 'e-mail 2: typ', 'e-mail 3: typ', 'e-mail: angezeigter name', 'e-mail 2: angezeigter name', 'e-mail 3: angezeigter name', 'priorität', 'vertraulichkeit', 'initialen');
const PARTS = { formatted: 'whole', street: 'street', city: 'city', 'po box': 'box', region: 'region', 'postal code': 'code', country: 'country', 'extended address': 'more' };

/** What a column is by its heading: { to, g, label }. Columns with the same g are about one thing, such as Phone 1. */
function heading(s, i) {
  const h = simple(s), m = /^(e mail|email|phone|address|website|event|relation|custom field|im|organization|jot|external id|calendar link|language|hobby|user defined field) (\d+) (.*)$/.exec(h);
  if (m) {
    const kind = { 'e mail': 'mail', email: 'mail', phone: 'tel', address: 'addr', website: 'web', event: 'date', relation: 'rel', im: 'chat', organization: 'work' }[m[1]] || 'own', what = m[3], g = `${kind}${m[1]}${m[2]}`;
    if (kind === 'work') return { to: { name: 'work.company', title: 'work.title', department: 'work.department', 'yomi name': 'work.sound' }[what] || 'skip', g };
    if (/^(?:type|label)$/.test(what)) return kind === 'chat' ? { to: 'skip', g } : { to: 'label', g };
    if (what === 'service') return { to: 'label', g };
    if (kind === 'addr' && PARTS[what]) return { to: `addr.${PARTS[what]}`, g };
    if (what === 'value') return { to: kind, g };
  }
  const to = HEADS.get(h);
  if (!to) return { to: h ? 'own' : 'skip', g: `own${i}`, label: s.trim() };
  if (to.includes('#')) return { to: to.split('#')[0], label: to.split('#')[1], g: `c${i}` };
  const a = /^addr\.(\w+):(.*)$/.exec(to);
  if (a) return { to: `addr.${a[1]}${a[2] ? `:${a[2]}` : ''}`, g: `a${a[2]}` };
  return { to, g: to.startsWith('work.') ? 'work' : `c${i}` };
}
const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** What a column without a heading seems to be. */
function guess(rows, i) {
  const l = rows.slice(0, 50).map((r) => r[i]?.trim()).filter(Boolean), most = (f) => l.length && l.filter(f).length >= l.length * 0.7;
  return !l.length ? 'skip' : most((s) => MAIL.test(s)) ? 'mail' : most((s) => /^[+(]?\d[\d\s()./-]{5,}$/.test(s) && s.replace(/\D/g, '').length >= 6 && !DATE.test(s)) ? 'tel' : most((s) => DATE.test(s)) ? 'date:birthday' : most((s) => /^(https?:|www\.)/i.test(s)) ? 'web' : null;
}
const DATE = /^\s*(\d{1,4})([-/.])\s?(\d{1,2})\2\s?(\d{1,4})(?:[ T].*)?$/;
/** Reads a table as far as somebody can look at it: { rows, headed, columns, dates }. `dates` is dmy, mdy or ymd, and `unsure` says if it could be another one. */
function look(bytes, { headed } = {}) {
  const rows = cells(decode(bytes).replace(/^\ufeff/, ''));
  if (!rows.length) throw new Error('This table is empty.');
  const wide = rows.reduce((n, r) => Math.max(n, r.length), 0);
  if (wide > 2000) throw new Error('This table has too many columns.');
  const named = Array.from({ length: wide }, (_, i) => heading(rows[0][i] || '', i)), hits = named.filter((c) => c.to !== 'own' && c.to !== 'skip').length;
  headed ??= hits > 0 && !rows[0].some((c) => MAIL.test(c.trim()) || /^\+?[\d\s()./-]{7,}$/.test(c.trim()));
  const body = headed ? rows.slice(1) : rows;
  let columns = named;
  if (!headed) { let names = 0; columns = named.map((_, i) => { const to = guess(body, i); return { to: to || (body.some((r) => r[i]?.trim()) ? ['name.first', 'name.last'][names++] || 'own' : 'skip'), g: `c${i}`, label: '' }; }); if (names === 1) for (const c of columns) if (c.to === 'name.first') c.to = 'name.full'; }
  columns.forEach((c, i) => { if (headed && !(rows[0][i] || '').trim() && body.some((r) => r[i]?.trim())) Object.assign(c, { to: 'own', label: `Column ${i + 1}` }); }); // cells without a heading aren't lost
  if (columns.some((c) => c.to === 'name.first' || c.to === 'name.last')) { for (const c of columns) if (c.to === 'name.full') c.to = 'skip'; } // Google writes both, and the parts say more
  if (!columns.some((c) => c.to === 'name.full' || c.to === 'name.first') && columns.some((c) => c.to === 'name.prefix') && !HEADS_HAVE(rows[0], 'last name', 'nachname')) for (const c of columns) if (c.to === 'name.prefix') c.to = 'work.title';
  for (const c of columns) { const m = /^addr\.\w+$/.exec(c.to); if (m && c.g?.startsWith('addraddress') && c.to === 'addr.whole' && columns.some((o) => o.g === c.g && o.to === 'addr.street')) c.spare = true; }
  let day = 0, month = 0, dot = 0, any = 0, year = 0;
  columns.forEach((c, i) => { if (!c.to.startsWith('date')) return; for (const r of body) { const m = DATE.exec(r[i] || ''); if (!m) continue; if (m[1].length > 2) { year++; continue; } any++; if (+m[1] > 12) day++; if (+m[3] > 12) month++; if (m[2] === '.') dot++; } });
  return { rows: body, headed, heads: headed ? Array.from({ length: wide }, (_, i) => rows[0][i] || '') : Array.from({ length: wide }, (_, i) => `Column ${i + 1}`), columns, dates: day || dot ? 'dmy' : month ? 'mdy' : any ? 'mdy' : 'ymd', unsure: any > 0 && !day && !month && !dot };
}
const HEADS_HAVE = (row, ...names) => row.some((h) => names.includes(simple(h)));

function dateFrom(s, how) {
  const m = DATE.exec(s);
  if (!m) return V.dateFrom(s);
  let [y, mo, d] = m[1].length > 2 ? [m[1], m[3], m[4]] : how === 'dmy' ? [m[4], m[3], m[1]] : [m[4], m[1], m[3]];
  if (+y === 0 && +mo === 0) return '';
  if (y.length < 3) y = +y > (new Date().getFullYear() % 100) ? 1900 + +y : 2000 + +y;
  const v = F.dateText({ y: +y === 1604 || +y === 0 ? undefined : +y, m: +mo, d: +d });
  return F.dateOf(v) ? v : s.trim();
}
const clean = (s) => s.replace(/^'(?=[=+\-@\t\r])/, ''); // what another program put in front so that it isn't run
const star = (s) => s.replace(/^\*\s*/, '').trim(), several = (s) => s.split(' ::: ').map((x) => x.trim());
const LABEL = { 'work fax': 'work fax', homefax: 'home fax', workfax: 'work fax', homepage: 'home page', 'home page': 'home page', cell: 'mobile' };
const labelled = (s) => { const t = star(s), l = t.toLowerCase(); return LABEL[l] || (C.LABELS.tel.concat(C.LABELS.mail, C.LABELS.web, C.LABELS.date, C.LABELS.rel).includes(l) ? l : C.LABELS.chat.find((c) => c.toLowerCase() === l) || (l === 'internet' ? '' : t)); };

/** Makes people out of a table, by what the columns are now: { people: [{ person, labels }], problems, all } */
function people(table) {
  const { rows, columns, heads, dates } = table, out = [], problems = []; let empty = 0;
  for (const row of rows) {
    const o = { name: {}, note: '' }, things = new Map(), labels = []; let star1 = 0;
    const thing = (g, kind) => { let t = things.get(g); if (!t) things.set(g, (t = { kind, parts: {}, label: undefined, values: [] })); t.kind ??= kind; return t; };
    columns.forEach((c, i) => {
      const s = clean((row[i] ?? '').trim()); if (!s || c.to === 'skip') return;
      const [to, l] = c.to.split(':'), g = c.g || `c${i}`;
      if (to === 'name.full') { Object.assign(o.name, { ...F.splitName(s), ...o.name }); return; }
      if (to.startsWith('name.')) { const k = to.slice(5); if (k !== 'as') o.name[k] = o.name[k] ? `${o.name[k]} ${s}` : s; else o.as = s; return; }
      if (to === 'note') { o.note += (o.note ? '\n' : '') + s; return; }
      if (to === 'labels') { for (const x of several(s).flatMap((y) => (s.includes(':::') || y.startsWith('*') ? [y] : y.split(/[;,]/)))) { const t = star(x); if (/^starred$/i.test(t)) star1 = 1; else if (t && !/^my ?contacts$/i.test(t)) labels.push(t); } return; }
      if (to === 'label') { thing(g).label = labelled(s); return; }
      const t = thing(g, to.split('.')[0]); if (l) t.label ??= l; else if (c.label) t.label ??= c.label;
      if (to.includes('.')) { const k = to.split('.')[1]; if (k === 'whole') t.whole = s; else t.parts[k] = t.parts[k] ? `${t.parts[k]}\n${s}` : s; } else t.values.push(...(/^(?:tel|mail|web|chat|date|rel)$/.test(to) ? several(s) : [s]));
    });
    for (const t of things.values()) {
      if (!t.kind) continue;
      const list = (o[t.kind] ??= []), label = t.label || '';
      if (t.kind === 'addr') { if (!Object.keys(t.parts).length) { if (t.whole) list.push(F.item('addr', label, { street: t.whole.replace(/ ::: /g, '\n') })); } else list.push(F.item('addr', label, t.parts)); } else if (t.kind === 'work') { if (Object.keys(t.parts).length) list.push(F.item('work', label, t.parts)); } else for (const v of t.values) { const x = t.kind === 'date' ? dateFrom(v, dates) : v; if (x) list.push(F.item(t.kind, label, x)); }
    }
    const as = o.as; delete o.as;
    if (as && as !== F.composed(o.name) && as !== o.work?.[0]?.value.company && as !== F.composed({ ...o.name, order: 'last' }) && as !== [o.name.last, o.name.first].filter(Boolean).join(', ') && as !== [o.name.last, [o.name.first, o.name.middle].filter(Boolean).join(' ')].filter(Boolean).join(', ')) o.name.as = as;
    if (star1) o.star = 1;
    const p = F.person(o);
    if (!F.nameOf(p) && !p.addr.length && !p.note) { empty++; continue; }
    out.push({ person: p, labels });
  }
  if (empty) problems.push(`${empty === 1 ? 'One row had' : `${empty} rows had`} nothing in ${empty === 1 ? 'it' : 'them'} that says who it is.`);
  const out2 = columns.map((c, i) => (c.to === 'skip' && rows.some((r) => r[i]?.trim()) && heads[i].trim() ? heads[i].trim() : null)).filter(Boolean);
  if (out2.length) problems.push(`Left out ${out2.length === 1 ? 'is the column' : 'are the columns'} ${out2.slice(0, 8).join(', ')}${out2.length > 8 ? ` and ${out2.length - 8} more` : ''}.`);
  return { people: out, problems, all: rows.length };
}

// ---- writing -------------------------------------------------------------------------------------------------------------

/** What another program could run as a formula gets a ' in front. Phone numbers don't need it. */
const guard = (s) => (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s()./-]+$/.test(s) ? `'${s}` : s);
const cell = (s) => (/[",\n\r]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** A table with the columns that Google has, so that Google, Apple and others know them: { text, guarded, left }. */
function write(book, { people: list } = {}) {
  const all = list || S.usual().arrange([...book.people.values()].filter((p) => !p.gone)).map((x) => x.p), most = (k) => all.reduce((n, p) => Math.max(n, p[k].length), 0), cols = [], col = (h, f) => cols.push([h, f]);
  for (const [k, h] of [['first', 'First Name'], ['middle', 'Middle Name'], ['last', 'Last Name'], ['firstSound', 'Phonetic First Name'], ['middleSound', 'Phonetic Middle Name'], ['lastSound', 'Phonetic Last Name'], ['prefix', 'Name Prefix'], ['suffix', 'Name Suffix'], ['nick', 'Nickname'], ['as', 'File As']]) col(h, (p) => p.name[k]);
  for (const [k, h] of [['company', 'Organization Name'], ['title', 'Organization Title'], ['department', 'Organization Department']]) col(h, (p) => p.work[0]?.value[k]);
  const born = (p) => p.date.find((d) => d.label === 'birthday'), days = (p) => p.date.filter((d) => d !== born(p)), own = (p) => [...p.own.map((x) => [x.label, x.value]), ...p.work.slice(1).map((x) => ['Work', [x.value.title, x.value.department, x.value.company].filter(Boolean).join(', ')])];
  const Cap = (l) => (l ? l[0].toUpperCase() + l.slice(1) : l);
  col('Birthday', (p) => { const v = born(p)?.value; return v?.startsWith('--') ? ` ${v}` : v; }); col('Notes', (p) => p.note); col('Labels', (p) => [...p.labels.map((l) => book.labels.get(l)?.name), ...(p.star ? ['* starred'] : []), '* myContacts'].filter(Boolean).join(' ::: '));
  const group = (n, h, get) => { for (let i = 0; i < n; i++) { col(`${h} ${i + 1} - Label`, (p) => Cap(get(p)[i]?.label)); col(`${h} ${i + 1} - Value`, (p) => get(p)[i]?.value); } };
  group(most('mail'), 'E-mail', (p) => p.mail); group(most('tel'), 'Phone', (p) => p.tel);
  for (let i = 0; i < most('addr'); i++) { const a = (p) => p.addr[i]?.value; col(`Address ${i + 1} - Label`, (p) => Cap(p.addr[i]?.label)); col(`Address ${i + 1} - Formatted`, (p) => a(p) && F.addressLines(a(p)).join('\n')); for (const [h, k] of [['Street', 'street'], ['City', 'city'], ['PO Box', 'box'], ['Region', 'region'], ['Postal Code', 'code'], ['Country', 'country'], ['Extended Address', 'more']]) col(`Address ${i + 1} - ${h}`, (p) => a(p)?.[k]); }
  group(most('web'), 'Website', (p) => p.web); group(all.reduce((n, p) => Math.max(n, days(p).length), 0), 'Event', days); group(most('rel'), 'Relation', (p) => p.rel);
  for (let i = 0; i < most('chat'); i++) { col(`IM ${i + 1} - Service`, (p) => p.chat[i]?.label); col(`IM ${i + 1} - Value`, (p) => p.chat[i]?.value); }
  const n = all.reduce((m, p) => Math.max(m, own(p).length), 0); for (let i = 0; i < n; i++) { col(`Custom Field ${i + 1} - Label`, (p) => own(p)[i]?.[0]); col(`Custom Field ${i + 1} - Value`, (p) => own(p)[i]?.[1]); }
  let guarded = 0;
  const line = (f) => cols.map((c) => { const s = f(c) || '', g = guard(s); if (g !== s) guarded++; return cell(g); }).join(',');
  const text = [cols.map((c) => cell(c[0])).join(','), ...all.map((p) => line((c) => c[1](p)))].join('\r\n') + '\r\n';
  const left = []; if (all.some((p) => p.pics.length)) left.push('pictures'); if (all.some((p) => p.vcard.length || p.also.length)) left.push('fields that came from other programs and aren’t shown here');
  return { text, guarded, left };
}
C.csv = { cells, look, people, write, heading, TARGETS, dateFrom };
})();
