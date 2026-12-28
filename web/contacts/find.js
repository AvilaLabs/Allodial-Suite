// Finding people by a few letters or a number, and putting them in order. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, { KINDS, PARTS } = F;

// ---- letters without their marks ------------------------------------------------------------------------------------

const OTHER = { ß: 'ss', ẞ: 'ss', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', ø: 'o', Ø: 'o', ł: 'l', Ł: 'l', đ: 'd', Đ: 'd', ð: 'd', Ð: 'd', þ: 'th', Þ: 'th', ı: 'i', ħ: 'h', Ħ: 'h', ŋ: 'n', Ŋ: 'n', '’': "'", ʼ: "'", '‘': "'" };
/** A text as it is compared, so that Jose finds José and lukasz finds Łukasz. */
function fold(s) {
  if (/^[\x20-\x7e]*$/.test(s)) return s.toLowerCase();
  return s.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[ßẞæÆœŒøØłŁđĐðÐþÞıħĦŋŊ’ʼ‘]/g, (c) => OTHER[c]).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).toLowerCase();
}

// ---- numbers -----------------------------------------------------------------------------------------------------------

const KEYS = '22233344455566677778889999';
/** Any digits as 0 to 9, whatever script they are written in. */
function plainDigits(s) { return /[^\x00-\x7f]/.test(s) ? s.normalize('NFKC').replace(/\p{Nd}/gu, (c) => { if (c <= '9') return c; let n = 0; for (let x = c.codePointAt(0); n < 9 && /\p{Nd}/u.test(String.fromCodePoint(x - 1)); x--) n++; return String(n); }) : s; }
/** The digits of a phone number: { digits, all: with the country, short: without what is only dialled at home, ext }. */
function number(v) {
  let s = plainDigits(String(v)).trim().replace(/^tel:/i, ''), ext = '';
  const m = /\s*(?:;ext=|ext\.?|extension|x|#|,|;|durchwahl|poste)\s*[:.]?\s*(\d{1,7})$/i.exec(s);
  if (m && /\d{4}/.test(s.slice(0, m.index).replace(/\D/g, ''))) { ext = m[1]; s = s.slice(0, m.index); }
  if (/\d[\d\s().-]*[a-z]{3}/i.test(s)) s = s.replace(/[a-z]/gi, (c) => KEYS[c.toLowerCase().charCodeAt(0) - 97]); // 1-800-FLOWERS
  const world = /^\s*\(?\s*(?:\+|00(?=[1-9]))/.test(s);
  if (world) s = s.replace(/\(\s*0\s*\)/, '');
  const digits = s.replace(/\D/g, ''), all = world ? digits.replace(/^00/, '') : '';
  return { digits: world ? all : digits, all, short: world ? all : /^1\d{10}$/.test(digits) ? digits.slice(1) : digits.replace(/^0+/, ''), ext };
}
/** If two numbers reach the same phone, as far as one can tell from looking at them. */
function sameNumber(a, b) {
  const [x, y] = [a, b].map((v) => (typeof v === 'string' ? number(v) : v));
  if (x.ext !== y.ext || !x.digits || !y.digits) return false;
  if (x.digits === y.digits) return true;
  if (!!x.all === !!y.all) return !x.all && x.short === y.short && x.short.length >= 7;
  const [w, n] = x.all ? [x, y] : [y, x];
  return n.short.length >= 7 && w.all.endsWith(n.short) && w.all.length - n.short.length <= 3;
}
/** If digits that somebody is typing are in a number, with or without the country and the zero in front. */
function inNumber(n, q) {
  if (n.digits.includes(q.digits) || (n.ext && n.ext.startsWith(q.digits))) return true;
  if (q.short.length < 3) return false;
  if (q.all) { if (!n.all) for (let k = 1; k <= 3; k++) if (q.all.length - k >= 3 && n.short.startsWith(q.all.slice(k))) return true; return false; }
  return q.digits[0] === '0' && n.digits.includes(q.short);
}

// ---- searching ------------------------------------------------------------------------------------------------------------

const known = new WeakMap();
const said = (kind, v) => (PARTS[kind] ? PARTS[kind].filter((k) => k !== 'cc' && v[k]).map((k) => v[k]).join(' ') : v);
/** What of a person is searched. It is made once, as people are never changed. */
function entry(p) {
  let e = known.get(p);
  if (e) return e;
  const n = p.name, name = ' ' + fold([n.as, F.composed(n), n.first, n.last, n.nick, F.soundOf(n)].filter(Boolean).join(' ')).replace(/[-.,'"()/]+/g, ' '), near = [], far = [];
  for (const w of p.work) near.push(said('work', w.value)); for (const m of p.mail) near.push(m.value); for (const m of p.chat) near.push(m.value);
  for (const k of KINDS) for (const i of p[k]) { if (!['work', 'mail', 'chat', 'tel'].includes(k)) far.push(k === 'date' ? `${i.value} ${dateWords(i.value)}` : said(k, i.value)); if (i.label) far.push(i.label); }
  if (p.note) far.push(p.note); for (const a of p.also) far.push(a[1]);
  known.set(p, (e = { name, near: ' ' + fold(near.join('\n')), far: ' ' + fold(far.join('\n')), numbers: p.tel.map((t) => number(t.value)) }));
  return e;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dateWords(s) { const d = F.dateOf(s); return d?.m ? [d.d, MONTHS[d.m - 1], d.y].filter(Boolean).join(' ') : ''; }
/** What somebody typed, ready to be compared. */
function query(q) {
  const s = String(q).trim().slice(0, 200), whole = fold(s), n = plainDigits(s);
  const digits = /^[\s+\d().\-/]+$/.test(n) && n.replace(/\D/g, '').length > 1 ? number(n) : null;
  return { text: whole, words: whole.replace(/[,'"()/]+/g, ' ').split(/\s+/).filter(Boolean).slice(0, 12), digits };
}
/** 0 if a word doesn't match, and otherwise more the better it does. */
function word(e, w, names) {
  const i = e.name.indexOf(' ' + w);
  if (i >= 0) return i === 0 ? 100 : 90;
  if (e.near.includes(' ' + w) || e.near.includes('\n' + w)) return 60;
  if (e.name.includes(w)) return 50;
  if (e.near.includes(w)) return 40;
  if (/^\d{2,}$/.test(w) && e.numbers.some((n) => inNumber(n, number(w)))) return 38;
  if (names) return 0;
  return e.far.includes(' ' + w) || e.far.includes('\n' + w) ? 30 : e.far.includes(w) ? 15 : 0;
}
function score(p, q) {
  const e = entry(p);
  let sum = 0;
  if (q.digits && e.numbers.some((n) => inNumber(n, q.digits))) return e.numbers.some((n) => n.digits.startsWith(q.digits.digits) || n.short.startsWith(q.digits.short || '-')) ? 95 : 85;
  for (const w of q.words) { const n = word(e, w); if (!n) return 0; sum += n; }
  return sum / q.words.length + (q.words.length > 1 && e.name.includes(' ' + q.text) ? 10 : 0);
}
/** Which value of a person is the reason that they were found, if it isn't the name: [kind, item], or ['note', line]. */
function reason(p, q) {
  const e = entry(p);
  if (q.digits) { const i = e.numbers.findIndex((n) => inNumber(n, q.digits)); if (i >= 0) return ['tel', p.tel[i]]; }
  const w = q.words.find((x) => !e.name.includes(x));
  if (!w) return null;
  for (const k of ['mail', 'work', 'tel', 'chat', 'addr', 'web', 'rel', 'own', 'date']) for (const [i, x] of p[k].entries()) if (k === 'tel' ? /\d{2}/.test(w) && inNumber(e.numbers[i], number(w)) : fold(k === 'date' ? `${x.value} ${dateWords(x.value)}` : said(k, x.value)).includes(w)) return [k, x];
  for (const l of p.note.split('\n')) if (fold(l).includes(w)) return ['note', l.trim()];
  for (const k of KINDS) for (const x of p[k]) if (fold(x.label).includes(w)) return [k, x];
  return null;
}
/** The people of a list who match, the best first, and those who match as well in the order they had. */
function search(people, text) {
  const q = query(text);
  if (!q.words.length) return people;
  const hits = [];
  for (const p of people) { const n = score(p, q); if (n) hits.push([p, n + (p.star ? 0.5 : 0)]); }
  return hits.sort((a, b) => b[1] - a[1]).map((h) => h[0]);
}

// ---- in order -----------------------------------------------------------------------------------------------------------------

const JAMO = 'ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ', ROWS = [['あ', 'ぁ'], ['か', 'か'], ['さ', 'さ'], ['た', 'た'], ['な', 'な'], ['は', 'は'], ['ま', 'ま'], ['や', 'ゃ'], ['ら', 'ら'], ['わ', 'ゎ']];
const PINYIN = [...'阿八嚓哒妸发旮哈讥咔垃妈拏噢妑七呥仨他屲夕丫帀'], PINYINS = [...'ABCDEFGHJKLMNOPQRSTWXYZ'];
/** Sorts as people do who speak these languages. */
function sorter(languages) {
  const compare = new Intl.Collator(languages, { numeric: true }).compare, alike = new Intl.Collator(languages, { sensitivity: 'base' }).compare, chinese = /^zh/.test(new Intl.Collator(languages).resolvedOptions().locale), letters = new Map();
  function find(c) {
    if (!c || !/\p{L}/u.test(c)) return '#';
    if (/\p{Script=Han}/u.test(c)) { if (!chinese) return '#'; for (let i = PINYIN.length - 1; i >= 0; i--) if (compare(c, PINYIN[i]) >= 0) return PINYINS[i]; return 'A'; }
    if (c >= '가' && c <= '힣') return JAMO[Math.floor((c.charCodeAt(0) - 0xac00) / 588)];
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c)) { const k = fold(c); let r = '#'; for (const [name, from] of ROWS) if (k >= from) r = name; return r; }
    const bare = [...c.normalize('NFD')][0], up = (s) => { const u = s.toLocaleUpperCase(languages); return [...u].length === 1 ? u : s; };
    if (/\p{Script=Latin}/u.test(c)) { for (const l of [bare, ...(OTHER[c] ? [OTHER[c]] : [])]) if (/^[a-z]+$/i.test(l) && alike(l, c) === 0) return l[0].toUpperCase(); return up(c); }
    return alike(bare, c) === 0 ? up(bare) : up(c);
  }
  const letter = (s) => { const c = [...F.firstLetter(s)][0] || ''; let l = letters.get(c); if (l === undefined) letters.set(c, (l = find(c))); return l; };
  const kept = { first: new WeakMap(), last: new WeakMap() };
  const place = (p, by) => { let x = kept[by].get(p); if (!x) { const parts = F.sortParts(p, by); kept[by].set(p, (x = { p, key: parts.join(' '), letter: letter(parts[0] || '') })); } return x; };
  /** Everybody in order, as { p, letter }. */
  function arrange(people, by = 'first') {
    const all = Array.from(people, (p) => place(p, by === 'last' ? 'last' : 'first')), groups = new Map();
    for (const x of all) { const g = groups.get(x.letter); if (g) g.push(x); else groups.set(x.letter, [x]); }
    const names = [...groups.keys()].sort((a, b) => (a === '#') - (b === '#') || compare(a, b));
    return names.flatMap((n) => groups.get(n).sort((a, b) => compare(a.key, b.key) || F.order(a.p.id, b.p.id)));
  }
  return { compare, letter, arrange };
}
let mine = null;
const languages = () => (typeof navigator !== 'undefined' && navigator.languages?.length ? [...navigator.languages] : ['en']);
const usual = () => (mine ??= sorter(languages()));

C.finding = { fold, number, sameNumber, inNumber, plainDigits, query, score, reason, search, sorter, usual, dateWords, said, MONTHS };
})();
