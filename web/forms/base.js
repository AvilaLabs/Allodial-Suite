// What a form is, what an answer is, and whether the two fit. docs/FORMS.md describes both files.
//
// The page that is sent to somebody has this part, fill.js and sent.js in it, as they are here. Each of them is one function for that
// reason, and `share` keeps it, so that its text can be written into the page.
'use strict';
var Forms = globalThis.Forms || { ending: 'alform', shared: [], share(part) { part(Forms); Forms.shared.push(part); } };
globalThis.Forms = Forms;

Forms.share(function base(Forms) {
  const VERSION = 1, ANSWER_ENDING = 'alanswer';
  const ID = /^(?!constructor$)[a-z0-9]{1,40}$/, EXTRA = /^(?!constructor$)[a-z][a-z0-9]{0,30}$/, ORDER = /^[0-9A-Za-z]{1,400}$/;
  const known = (v) => (typeof v === 'string' && ID.test(v) ? v : undefined);
  const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
  const newId = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => LETTERS[x & 31]).join('');
  /** The same name on every computer for the same parts. */
  function derive(...parts) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (const c of parts.join('\n')) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return 'm' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  // ---- what is allowed --------------------------------------------------------------------------------------------------

  const damaged = (why = 'This form is damaged, and can’t be read.') => new Error(why);
  const NEWER = 'This form was made by a newer version of Allodial Forms.', LARGE = 'This form is too large to be opened here.';
  /** Text without anything that can't be shown or written back the same. */
  const clean = (s) => String(s).replace(/\r\n?|[\u2028\u2029\u000b\u000c]/g, '\n').replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f\ufeff\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (c) => (c.length === 2 ? c : '\ufffd'));
  const text = (most) => (v) => (typeof v === 'string' ? clean(v.slice(0, most)) || undefined : undefined);
  const line = (most) => (v) => (typeof v === 'string' ? clean(v.slice(0, most)).replace(/[\n\t]/g, ' ') || undefined : undefined);
  const yes = (v) => (v ? 1 : undefined);
  const number = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e15 ? v || 0 : undefined);
  const whole = (from, to) => (v) => (Number.isInteger(v) && v >= from && v <= to ? v : undefined);
  const order = (v) => (typeof v === 'string' && ORDER.test(v) ? v : undefined);
  const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /** JSON with sorted names, so the same content is always the same text. */
  function pack(v) {
    if (Array.isArray(v)) return `[${v.map(pack).join()}]`;
    if (v && typeof v === 'object') return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${pack(v[k])}`).join()}}`;
    return JSON.stringify(v);
  }
  const same = (a, b) => a === b || (a !== undefined && b !== undefined && pack(a) === pack(b));
  function deep(v, left = 12) { if (left < 0) throw damaged(); if (v && typeof v === 'object') for (const k of Object.keys(v)) deep(v[k], left - 1); return v; }
  /** What a newer version wrote and this one doesn't know. It isn't shown, and it stays in the file. */
  function rest(from, names) {
    const out = {};
    for (const k of Object.keys(from)) if (!Object.hasOwn(names, k) && EXTRA.test(k) && from[k] != null) out[k] = deep(from[k]);
    return out;
  }
  function fields(from, rules) {
    if (!isMap(from)) throw damaged();
    const out = {};
    for (const k of Object.keys(rules)) { const v = from[k] == null ? undefined : rules[k](from[k]); if (v !== undefined) out[k] = v; }
    return Object.assign(out, rest(from, rules));
  }
  /** Things with names of their own, such as { id: thing }. */
  // As many as one form takes in. Reading allows four times as many, because two computers can each add some before they meet, and what was
  // saved has to open again.
  const MOST = { answers: 100000, items: 5000, pictures: 2000, options: 2000, rows: 500, cols: 100 };
  const CALLED = { answers: 'answers', items: 'questions and parts', pictures: 'pictures', options: 'options', rows: 'rows', cols: 'columns' };
  /** Why a change can't be made, if there would be more in the form than it takes in. Taking something out is always possible. */
  function tooMany(was, doc) {
    const over = (a, b, what) => { if (a === b || !b) return null; const n = Object.keys(b).length; return n > MOST[what] && n > Object.keys(a || {}).length ? `A form can’t have more than ${MOST[what].toLocaleString('en-US')} ${CALLED[what]}. Nothing was added.` : null; };
    for (const what of ['answers', 'items', 'pictures']) { const no = over(was[what], doc[what], what); if (no) return no; }
    if (was.items !== doc.items) for (const [k, o] of Object.entries(doc.items)) if (o !== was.items[k]) for (const what of ['options', 'rows', 'cols']) { const no = over(was.items[k]?.[what], o[what], what); if (no) return no.replace('A form', 'A question'); }
    return null;
  }
  const group = (read, most) => (v) => {
    if (!isMap(v)) throw damaged();
    const out = {}, names = Object.keys(v);
    if (names.length > most) throw damaged(LARGE);
    for (const k of names) { if (!known(k)) throw damaged(); out[k] = read(v[k]); }
    return names.length ? out : undefined;
  };

  // ---- questions --------------------------------------------------------------------------------------------------------

  // Kinds of one family have the same kind of answer, so a question can change from one to the other and keep its answers.
  const FAMILY = { short: 'text', long: 'text', email: 'text', number: 'number', choice: 'choice', choices: 'choice', dropdown: 'choice', scale: 'scale', rating: 'scale', grid: 'grid', date: 'date', time: 'time' };
  const isKnown = (kind) => Object.hasOwn(FAMILY, kind) || kind === 'text' || kind === 'section';
  const asks = (item) => Object.hasOwn(FAMILY, item.kind);
  const DATE = /^\d{4}-\d\d-\d\d$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  const isDate = (v) => { if (typeof v !== 'string' || !DATE.test(v)) return false; const d = new Date(`${v}T00:00:00Z`); return !isNaN(d) && d.toISOString().slice(0, 10) === v; };
  const isTime = (v) => typeof v === 'string' && TIME.test(v);

  // What an answer can be asked to be, and for which kinds.
  const CHECKS = { length: ['short', 'long'], digits: ['short'], letters: ['short'], phone: ['short'], web: ['short'], has: ['short', 'long'], lacks: ['short', 'long'], starts: ['short', 'long'], ends: ['short', 'long'], shape: ['short'], range: ['number'], count: ['choices'], dates: ['date'], times: ['time'] };
  function check(v) {
    if (!isMap(v) || !Object.hasOwn(CHECKS, v.how)) return undefined;
    const end = (x) => (v.how === 'dates' ? (isDate(x) ? x : undefined) : v.how === 'times' ? (isTime(x) ? x : undefined) : v.how === 'range' ? number(x) : whole(0, 1e6)(x));
    return fields(v, { how: (x) => x, min: end, max: end, text: line(500), say: line(500) });
  }
  const checkOf = (item) => (item.check && CHECKS[item.check.how].includes(item.kind) ? item.check : null);
  const OPTION = { order, text: line(2000), go: known, gone: yes }, LINE = { order, text: line(2000), gone: yes };
  const inOrder = (rules) => (v) => { const o = fields(v, rules); o.order ??= 'V'; return o; };
  const right = (v) => { if (!Array.isArray(v)) return undefined; const l = v.slice(0, 100).map((x) => (typeof x === 'string' ? line(2000)(x) : number(x))).filter((x) => x !== undefined); return l.length ? l : undefined; };
  const ITEM = {
    kind: (v) => (typeof v === 'string' && /^[a-z]{1,20}$/.test(v) ? v : undefined), order, title: line(4000), about: text(20000), need: yes, gone: yes, pic: known, alt: line(1000), check, whole: yes,
    options: group(inOrder(OPTION), 4 * MOST.options), other: yes, mix: yes, from: whole(0, 0), to: whole(2, 10), low: line(200), high: line(200), stars: whole(3, 10), rows: group(inOrder(LINE), 4 * MOST.rows), cols: group(inOrder(LINE), 4 * MOST.cols), many: yes, once: yes,
    next: known, points: (v) => (number(v) > 0 && v <= 10000 ? Math.round(v * 100) / 100 : undefined), right, why: text(20000),
  };
  const FORM = { title: line(4000), about: text(20000), pic: known, alt: line(1000), next: known, thanks: text(20000), back: text(20000), closed: yes, shut: text(20000), quiz: yes, show: yes };
  function item(v) { const o = fields(v, ITEM); if (!o.kind) throw damaged(); o.order ??= 'V'; return o; }

  const PICTURES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
  function picture(v) { if (!Array.isArray(v) || !PICTURES.includes(v[0]) || typeof v[1] !== 'string' || v[1].length > 14e6 || !BASE64.test(v[1])) throw damaged(); return [v[0], v[1]]; }

  // ---- answers ------------------------------------------------------------------------------------------------------------

  /** An answer to one question, whatever that question is by now. A text, a number, a list of options, or a list for each row. */
  function value(v) {
    if (typeof v === 'string') return text(50000)(v);
    if (typeof v === 'number') return number(v);
    if (Array.isArray(v)) {
      const seen = new Set(), l = [];
      for (const x of v.slice(0, 2000)) {
        const other = isMap(x) && typeof x.other === 'string' ? line(5000)(x.other) : undefined, one = other !== undefined ? { other } : known(x), key = pack(one ?? null);
        if (one !== undefined && !seen.has(key)) { seen.add(key); l.push(one); }
      }
      return l.length ? l : undefined;
    }
    if (isMap(v)) { const out = {}; for (const k of Object.keys(v).slice(0, 500)) if (known(k)) { const l = Array.isArray(v[k]) ? [...new Set(v[k].slice(0, 100).filter(known))] : []; if (l.length) out[k] = l; } return Object.keys(out).length ? out : undefined; }
    return undefined;
  }
  function given(v) { const out = {}; if (isMap(v)) for (const k of Object.keys(v).slice(0, 5000)) if (known(k)) { const x = value(v[k]); if (x !== undefined) out[k] = x; } return out; }
  const stamp = (v) => (Number.isSafeInteger(v) && v > 0 && v < 8.64e15 ? v : 0);
  const two = (v) => (Array.isArray(v) && v.length === 2 ? [line(4000)(v[0]) || '', text(50000)(v[1]) || ''] : undefined);
  /** `in` has the answers by question. `left` has what didn't fit the form, as [question, answer] in words. */
  const ANSWER = { at: stamp, in: given, left: (v) => { const out = {}; if (isMap(v)) for (const k of Object.keys(v).slice(0, 5000)) if (known(k) && two(v[k])) out[k] = two(v[k]); return Object.keys(out).length ? out : undefined; }, how: (v) => (v === 'file' ? v : undefined) };
  function answer(v) { const a = fields(v, ANSWER); a.at ??= 0; a.in ??= {}; return a; }

  /** If an answer has the form that this question asks for. */
  function fits(item, v) {
    switch (FAMILY[item.kind]) {
      case 'text': return typeof v === 'string';
      case 'number': case 'scale': return typeof v === 'number';
      case 'choice': return Array.isArray(v);
      case 'grid': return isMap(v);
      case 'date': return isDate(v);
      case 'time': return isTime(v);
      default: return false;
    }
  }

  // ---- the form as a whole ------------------------------------------------------------------------------------------------

  const byOrder = (a, b) => (a[1].order < b[1].order ? -1 : a[1].order > b[1].order ? 1 : a[0] < b[0] ? -1 : 1);
  /** [id, thing] in order, without what was taken out. */
  const listed = (things, all) => (things ? Object.entries(things).filter(([, o]) => all || !o.gone).sort(byOrder) : []);
  const HEAD = { allodial: 1, version: 1, id: 1, form: 1, items: 1, pictures: 1, answers: 1, gone: 1, kept: 1, seen: 1 };
  /** The form from what JSON gave. Everything that isn't allowed is left out, or it says that the file is damaged. */
  function fromJson(o) {
    if (!isMap(o) || o.allodial !== 'forms' || !Number.isInteger(o.version)) throw damaged('This isn’t a file of Allodial Forms.');
    if (o.version > VERSION) throw damaged(NEWER);
    if (!known(o.id)) throw damaged();
    const items = group(item, 4 * MOST.items)(o.items ?? {}) || {}, gone = {}, seen = {};
    if (Object.hasOwn(items, 'end') || Object.hasOwn(items, 'first')) throw damaged();
    if (o.gone != null) { if (!Array.isArray(o.gone)) throw damaged(); for (const k of o.gone) if (known(k)) gone[k] = 1; }
    const answers = group(answer, 4 * MOST.answers)(o.answers ?? {}) || {};
    for (const k of Object.keys(gone)) delete answers[k];
    for (const [k, n] of Object.entries(o.seen || {})) if (known(k) && Number.isSafeInteger(n) && n > 0) seen[k] = n;
    const kept = group((v) => fields(v, { of: known, what: line(40), text: text(50000) }), 4 * MOST.answers)(o.kept ?? {}) || {};
    return { id: o.id, form: fields(o.form ?? {}, FORM), items, pictures: group(picture, 4 * MOST.pictures)(o.pictures ?? {}) || {}, answers, gone, kept, seen, more: rest(o, HEAD) };
  }

  /** What an option, a row or a column is called. One without a text is called by its number. */
  function nameOf(item, what, id) {
    const o = item[what]?.[id];
    if (!o) return '?';
    if (o.text) return o.text;
    const l = listed(item[what], o.gone), i = l.findIndex(([k]) => k === id);
    return `${{ options: 'Option', rows: 'Row', cols: 'Column' }[what]} ${i + 1}`;
  }
  const titleOf = (item) => item.title || 'Question without a title';
  const scaleOf = (item) => (item.kind === 'rating' ? [1, item.stars || 5] : [item.from ?? 1, item.to || 5]);

  /** The form in parts. The first one has the title of the form, and each section begins another one. */
  function parts(doc) {
    const out = [{ id: 'first', title: doc.form.title, about: doc.form.about, pic: doc.form.pic, alt: doc.form.alt, next: doc.form.next, items: [] }];
    for (const [id, o] of listed(doc.items)) if (o.kind === 'section') out.push({ id, title: o.title, about: o.about, pic: o.pic, alt: o.alt, next: o.next, items: [] }); else if (isKnown(o.kind)) out[out.length - 1].items.push([id, o]);
    return out;
  }
  const canGo = (item) => item.kind === 'choice' || item.kind === 'dropdown';
  /** Which part comes after part `i`, or -1 if that was the last. The last question with a way of its own decides, then the part. */
  function after(all, i, values) {
    let go;
    for (const [id, o] of all[i].items) if (canGo(o) && Array.isArray(values[id])) for (const x of values[id]) if (typeof x === 'string' && o.options?.[x]?.go) go = o.options[x].go;
    for (const to of [go, all[i].next]) {
      if (to === 'end') return -1;
      const n = to ? all.findIndex((p) => p.id === to) : -1;
      if (n >= 0) return n;
    }
    return i + 1 < all.length ? i + 1 : -1;
  }
  /** The parts that somebody with these answers sees, from part `from`. A form can lead in a circle, so no part is taken twice. */
  function way(all, values, from = 0) { const out = []; for (let i = from; i >= 0 && !out.includes(i); i = after(all, i, values)) out.push(i); return out; }

  // ---- what is typed, and whether it will do ----------------------------------------------------------------------------------

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dayName = (v) => { const [y, m, d] = v.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
  /** A number as people write it. 1,234 could be two numbers, so it isn't guessed. */
  function readNumber(s) {
    s = s.replace(/[\s\u00a0\u202f'’]/g, '').replace('−', '-');
    if (/^[-+]?\d{1,3},\d{3}$/.test(s) && !/^[-+]?0/.test(s)) return { wrong: `Write ${s.replace(',', '')} or ${s.replace(',', '.')}, so that it’s clear which one you mean.` };
    if (/^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); else if (/^[-+]?[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(s) || /^[-+]?[1-9]\d{0,2}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(',', '.');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) || number(+s) === undefined) return { wrong: 'Write a number, such as 12 or 3.5.' };
    return { value: number(+s) };
  }
  const LETTER = /\p{L}/u, chars = (s) => [...s].length;
  function looksLike(s, shape) { const a = [...s], b = [...shape]; return a.length === b.length && b.every((c, i) => (LETTER.test(c) ? LETTER.test(a[i]) : /\d/.test(c) ? /\d/.test(a[i]) : a[i] === c)); }
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const span = (min, max, say = (x) => x) => (min !== undefined && max !== undefined ? (min === max ? `${say(min)}` : `from ${say(min)} to ${say(max)}`) : min !== undefined ? `of at least ${say(min)}` : `of at most ${say(max)}`);
  /** What is wrong with a text, by the check of the question, or an empty text. */
  function against({ how, min, max, text: t = '' }, v) {
    const n = typeof v === 'string' ? chars(v.trim()) : 0, low = (s) => s.toLowerCase();
    const out = (x) => (min !== undefined && x < min) || (max !== undefined && x > max);
    switch (how) {
      case 'length': return !out(n) ? '' : min !== undefined && n < min ? `Write at least ${plural(min, 'character')}. It has ${n} now.` : `Write at most ${plural(max, 'character')}. It has ${n} now.`;
      case 'digits': return /^\d+$/.test(v.trim()) ? '' : 'Write only digits, such as 1234.';
      case 'letters': return /^[\p{L}\p{M}\s'’-]+$/u.test(v.trim()) ? '' : 'Write only letters.';
      case 'phone': return /^[\d\s+()/.-]+$/.test(v.trim()) && v.replace(/\D/g, '').length >= 5 ? '' : 'Write a phone number, such as +1 555 010 0199.';
      case 'web': return /^(https?:\/\/)?[^\s/.]+(\.[^\s/.]+)+(\/\S*)?$/i.test(v.trim()) ? '' : 'Write a web address, such as example.org.';
      case 'has': return low(v).includes(low(t)) ? '' : `“${t}” has to be in it.`;
      case 'lacks': return !t || !low(v).includes(low(t)) ? '' : `Write it without “${t}”.`;
      case 'starts': return low(v.trim()).startsWith(low(t)) ? '' : `It has to begin with “${t}”.`;
      case 'ends': return low(v.trim()).endsWith(low(t)) ? '' : `It has to end with “${t}”.`;
      case 'shape': return !t || looksLike(v.trim(), t) ? '' : `Write it like ${t}.`;
      case 'range': return !out(v) ? '' : `Write a number ${span(min, max)}.`;
      case 'count': return !out(v.length) ? '' : min !== undefined && v.length < min ? `Choose at least ${min}. You have ${v.length} now.` : `Choose at most ${max}. You have ${v.length} now.`;
      case 'dates': return !out(v) ? '' : min !== undefined && max !== undefined ? `Choose a day ${span(min, max, dayName)}.` : min !== undefined ? `Choose ${dayName(min)} or later.` : `Choose ${dayName(max)} or earlier.`;
      case 'times': return !out(v) ? '' : min !== undefined && max !== undefined ? `Choose a time ${span(min, max)}.` : min !== undefined ? `Choose ${min} or later.` : `Choose ${max} or earlier.`;
      default: return '';
    }
  }
  const MISSING = { short: 'Write something here.', long: 'Write something here.', email: 'Write your email address here.', number: 'Write a number here.', choice: 'Choose one of these.', choices: 'Choose at least one of these.', dropdown: 'Choose one from the list.', scale: 'Choose one of the numbers.', rating: 'Choose how many stars.', date: 'Choose a date.', time: 'Choose a time.' };
  /** What has to be done before this answer will do, or an empty text. */
  function problem(item, v) {
    if (v === undefined) return item.need ? (item.kind === 'grid' ? 'Choose something in each row.' : MISSING[item.kind] || '') : '';
    if (!fits(item, v)) return 'This doesn’t fit the question.';
    if (item.kind === 'email' && !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(v.trim())) return 'Write an email address, such as ana@example.org.';
    if (item.kind === 'number' && item.whole && !Number.isInteger(v)) return 'Write a whole number, such as 12.';
    if (item.kind === 'grid') {
      const open = item.need ? listed(item.rows).filter(([r]) => !v[r]).map(([r]) => nameOf(item, 'rows', r)) : [];
      if (open.length) return `Choose something in each row. ${open.length === 1 ? `“${open[0]}” is still open.` : `${open.length} are still open.`}`;
      if (item.once) for (const [c] of listed(item.cols)) if (Object.values(v).filter((l) => l.includes(c)).length > 1) return `Choose each column only once. “${nameOf(item, 'cols', c)}” is there more than once.`;
    }
    const c = checkOf(item), wrong = c && against(c, v);
    return wrong ? c.say || wrong : '';
  }

  // ---- points ------------------------------------------------------------------------------------------------------------------

  const plain = (s) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  const isScored = (item) => asks(item) && item.kind !== 'grid' && !!item.points && !!item.right;
  function isRight(item, v) {
    if (v === undefined || !fits(item, v) || !item.right) return false;
    if (Array.isArray(v)) return item.kind === 'choices' ? v.length === item.right.length && v.every((x) => item.right.includes(x)) : v.length === 1 && item.right.includes(v[0]);
    return item.right.some((r) => (typeof r === 'string' && typeof v === 'string' ? plain(r) === plain(v) : r === v));
  }
  /** The points for a whole answer, of those that could be had on the way that somebody took. */
  function score(doc, values) {
    const all = parts(doc); let got = 0, of = 0;
    for (const i of way(all, values)) for (const [id, o] of all[i].items) if (isScored(o)) { of += o.points; if (isRight(o, values[id])) got += o.points; }
    return { got: Math.round(got * 100) / 100, of: Math.round(of * 100) / 100 };
  }

  // ---- answers in words, and in a file of their own ------------------------------------------------------------------------------

  /** An answer in words, whatever kind it is. `names` gives the names of options that aren't in the question any more. */
  function inWords(item, v, sep = ', ', names = null) {
    const name = (what, id) => (item[what]?.[id] ? nameOf(item, what, id) : names?.[what]?.[id] || '?');
    if (typeof v === 'string') return isDate(v) && item.kind === 'date' ? dayName(v) : v;
    if (typeof v === 'number') return String(v);
    const rank = (what, id) => { const o = item[what]?.[id]; return o ? o.order : '~'; }, sorted = (what, l) => [...l].sort((a, b) => { const p = rank(what, a), q = rank(what, b); return p < q ? -1 : p > q ? 1 : 0; });
    if (Array.isArray(v)) return [...sorted('options', v.filter((x) => typeof x === 'string')).map((x) => name('options', x)), ...v.filter((x) => typeof x !== 'string').map((x) => x.other)].join(sep);
    if (isMap(v)) return sorted('rows', Object.keys(v)).map((r) => `${name('rows', r)}: ${sorted('cols', v[r]).map((c) => name('cols', c)).join(sep)}`).join('\n');
    return '';
  }
  /** The file with somebody's answers. It also has what was asked, so that it can still be read if the form changes. */
  function answerFile(doc, id, at, values) {
    const asked = {};
    for (const q of Object.keys(values).sort()) {
      const o = doc.items[q], v = values[q], a = asked[q] = { kind: o.kind, title: titleOf(o) }, put = (what, ids) => { a[what] = {}; for (const k of ids) if (o[what]?.[k]) a[what][k] = nameOf(o, what, k); };
      if (Array.isArray(v)) put('options', v.filter((x) => typeof x === 'string')); else if (isMap(v)) { put('rows', Object.keys(v)); put('cols', Object.values(v).flat()); }
    }
    return `${JSON.stringify({ allodial: 'form answers', version: 1, form: doc.id, id, title: doc.form.title || '', at, in: values, asked }, null, 1)}\n`;
  }
  const NO_ANSWER = 'It has no answers to a form in it.';
  /** A file with answers, which can come from anybody. */
  function readAnswerFile(s) {
    let o;
    try { o = JSON.parse(s.slice(Math.max(0, s.indexOf('{')), s.lastIndexOf('}') + 1)); } catch { throw new Error(NO_ANSWER); }
    if (!isMap(o) || o.allodial !== 'form answers' || !Number.isInteger(o.version)) throw new Error(NO_ANSWER);
    if (o.version > 1) throw new Error('It was made by a newer version of Allodial Forms.');
    if (!known(o.form) || !known(o.id)) throw new Error('It is damaged.');
    const names = (v) => { const out = {}; if (isMap(v)) for (const k of Object.keys(v).slice(0, 2000)) if (known(k)) { const t = line(2000)(v[k]); if (t) out[k] = t; } return out; }, asked = {};
    if (isMap(o.asked)) for (const k of Object.keys(o.asked).slice(0, 5000)) if (known(k) && isMap(o.asked[k])) { const a = o.asked[k]; asked[k] = { title: line(4000)(a.title) || '', options: names(a.options), rows: names(a.rows), cols: names(a.cols) }; }
    return { form: o.form, id: o.id, title: line(4000)(o.title) || '', at: stamp(o.at), in: given(o.in), asked };
  }

  const link = (v) => { try { const u = new URL(v); return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null; } catch { return null; } };

  Object.assign(Forms, { MOST, tooMany, VERSION, ANSWER_ENDING, PICTURES, NEWER, LARGE, HEAD, FORM, ITEM, OPTION, LINE, ANSWER, FAMILY, CHECKS, MONTHS, newId, derive, known, clean, pack, same, fromJson, damaged, value, answer, fits, isKnown, asks, isDate, isTime, checkOf, listed, byOrder, nameOf, titleOf, scaleOf, parts, after, way, canGo, dayName, readNumber, problem, isScored, isRight, score, inWords, answerFile, readAnswerFile, link, plural });
});
