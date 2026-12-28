// Every change that can be made to a note or a board, as plain functions. They take the old one and give a new one, and never
// touch the page. A place is { id: a line, at: how many letters are before it }, and a selection goes from `a` to `h`.
'use strict';
(() => {
  const N = typeof module !== 'undefined' ? require('./merge.js') : Notes, F = N.format, M = N.merging;
  const { row, run, join, slice, length, plain, shape, look, NORMAL, PLAIN, lineId } = F;

  // ---- the order on the screen -----------------------------------------------------------------------------------------

  const isBox = (l) => l.a.is === 'check', isList = (l) => F.LISTS.includes(l.a.is), deep = (l) => l.a.in || 0;
  /**
   * What stands below what. Ticked items go to the end of their list, under a line that says how many there are. In the file they
   * stay where they were, so an item that is unticked goes back to its place. Gives lines, and { fold, n, open } for that line.
   */
  function shown(body, folded = false) {
    const out = [];
    for (let i = 0; i < body.length;) {
      if (!isBox(body[i])) { out.push(body[i++]); continue; }
      const from = i;
      while (i < body.length && isBox(body[i])) i++;
      const all = body.slice(from, i), done = all.filter((l) => l.a.done);
      out.push(...all.filter((l) => !l.a.done));
      if (done.length) out.push({ fold: done.length, open: !folded }, ...(folded ? [] : done));
    }
    return out;
  }
  const lines = (body, folded) => shown(body, folded).filter((l) => l.id);
  /** The numbers in front of numbered lines. */
  function numbers(body) {
    const out = new Map(), at = [];
    for (const l of body) {
      if (!isList(l)) { at.length = 0; continue; }
      const d = deep(l);
      at.length = Math.min(at.length, d + 1);
      if (l.a.is === 'number') { at[d] = (at[d] || 0) + 1; out.set(l.id, at[d]); } else at[d] = 0;
    }
    return out;
  }

  // ---- places -------------------------------------------------------------------------------------------------------------

  const caret = (id, at = 0) => ({ a: { id, at }, h: { id, at } }), shut = (s) => s.a.id === s.h.id && s.a.at === s.h.at;
  const get = (body, id) => body.find((l) => l.id === id), nth = (body, id) => body.findIndex((l) => l.id === id);
  const end = (l) => ({ id: l.id, at: length(l.runs) });
  /** There is always a line to write in. */
  const filled = (body, id) => (body.length ? body : [row(id || lineId())]);
  /** The selection as it is allowed in these lines. */
  function inside(body, sel) {
    const fix = (p) => { const l = get(body, p?.id); return l ? { id: l.id, at: Math.max(0, Math.min(length(l.runs), p.at)) } : { id: body[0].id, at: 0 }; };
    return { a: fix(sel.a), h: fix(sel.h) };
  }
  /** The two ends of a selection, the upper one first, and the lines from one to the other as they are on the screen. */
  function span(body, sel, folded) {
    const seen = lines(body, folded), i = nth(seen, sel.a.id), j = nth(seen, sel.h.id), back = i > j || (i === j && sel.a.at > sel.h.at);
    return { from: back ? sel.h : sel.a, to: back ? sel.a : sel.h, all: seen.slice(Math.min(i, j), Math.max(i, j) + 1), seen };
  }
  /** The part of each line that is selected: { l, from, to }. */
  const pieces = (body, sel, folded) => { const { from, to, all } = span(body, sel, folded); return all.map((l, i) => ({ l, from: i ? 0 : from.at, to: i === all.length - 1 ? to.at : length(l.runs) })); };
  const swap = (body, ...now) => { const by = new Map(now.map((l) => [l.id, l])); return body.map((l) => by.get(l.id) || l); };
  /** How the letters look that would be typed here. A link doesn't go on after its last letter. */
  function lookAt(body, { id, at }) {
    const l = get(body, id), a = at ? slice(l.runs, at - 1, at)[0]?.a : l.runs[0]?.a, b = slice(l.runs, at, at + 1)[0]?.a;
    if (!a) return PLAIN;
    return a.link && (!at || b?.link !== a.link) ? look({ ...a, link: undefined }) : a;
  }
  /** What all of the selected letters have in common. */
  function common(body, sel, folded) {
    if (shut(sel)) return lookAt(body, sel.h);
    const all = pieces(body, sel, folded).flatMap((p) => slice(p.l.runs, p.from, p.to)).map((r) => r.a);
    return all.length ? Object.fromEntries(Object.entries(all[0]).filter(([k, v]) => all.every((a) => a[k] === v))) : PLAIN;
  }
  const textIn = (body, sel, folded) => pieces(body, sel, folded).map((p) => plain(slice(p.l.runs, p.from, p.to))).join('\n');

  // ---- letters ----------------------------------------------------------------------------------------------------------------

  function remove(body, sel, folded) {
    if (shut(sel)) return { body, sel };
    const { from, to, all } = span(body, sel, folded), a = all[0], z = all[all.length - 1], gone = new Set(all.slice(1).map((l) => l.id));
    const now = row(a.id, a.a, join(slice(a.runs, 0, from.at), slice(z.runs, to.at)));
    return { body: swap(body.filter((l) => !gone.has(l.id)), now), sel: caret(a.id, from.at) };
  }
  function type(body, sel, text, a, folded) {
    a ??= shut(sel) ? lookAt(body, sel.h) : slice(get(body, span(body, sel, folded).from.id).runs, span(body, sel, folded).from.at)[0]?.a || PLAIN;
    const out = remove(body, sel, folded), { id, at } = out.sel.h, l = get(out.body, id), t = F.clean(text);
    return { body: swap(out.body, row(id, l.a, join(slice(l.runs, 0, at), t ? [run(t, a)] : [], slice(l.runs, at)))), sel: caret(id, at + t.length) };
  }
  /** Enter. In an empty item of a list it ends the list. */
  function split(body, sel, folded) {
    const out = remove(body, sel, folded), { id, at } = out.sel.h, i = nth(out.body, id), l = out.body[i], long = length(l.runs);
    if (!long && isList(l) && shut(sel)) return { body: swap(out.body, row(id, shape(deep(l) ? { ...l.a, in: deep(l) - 1 || undefined } : {}))), sel: caret(id) };
    const put = (at, ...now) => [...out.body.slice(0, at), ...now, ...out.body.slice(at)];
    if (!at && long) { const n = row(lineId(), isList(l) ? shape({ ...l.a, done: undefined }) : NORMAL); return { body: put(i, n), sel: caret(id) }; }
    const n = row(lineId(), isList(l) ? l.a : NORMAL, slice(l.runs, at));
    return { body: swap(put(i + 1, n), row(id, l.a, slice(l.runs, 0, at))), sel: caret(n.id) };
  }
  const SPACE = /\s/, WORD = /[\p{L}\p{N}_]/u;
  /** How many letters to take away, so that neither an emoji nor a letter with its accents is cut in half. */
  function step(text, at, d, word) {
    if (!word) { const all = M.letters(d < 0 ? text.slice(Math.max(0, at - 40), at) : text.slice(at, at + 40)); return (d < 0 ? all[all.length - 1] : all[0])?.length || 0; }
    let i = at;
    const c = () => text[d < 0 ? i - 1 : i], more = (f) => { while (c() !== undefined && f(c())) i += d; };
    more((x) => SPACE.test(x));
    if (c() !== undefined) { if (WORD.test(c())) more((x) => WORD.test(x)); else more((x) => !WORD.test(x) && !SPACE.test(x)); }
    return Math.abs(i - at);
  }
  /** Backspace and Delete, for a letter or a word. */
  function erase(body, sel, d, word, folded) {
    if (!shut(sel)) return remove(body, sel, folded);
    const { id, at } = sel.h, seen = lines(body, folded), i = nth(seen, id), l = seen[i], text = plain(l.runs), n = step(text, at, d, word);
    if (n) return remove(body, { a: { id, at: d < 0 ? at - n : at }, h: { id, at: d < 0 ? at : at + n } });
    const other = seen[i + d];
    if (d < 0) {
      if (deep(l)) return { body: swap(body, row(id, shape({ ...l.a, in: deep(l) - 1 || undefined }), l.runs)), sel };
      // The start of a list or a heading becomes plain text first. In the middle of a list, the item joins the one above.
      if (l.a !== NORMAL && !(isList(l) && other && other.a.is === l.a.is && !!other.a.done === !!l.a.done)) return { body: swap(body, row(id, NORMAL, l.runs)), sel };
    }
    if (!other) return { body, sel };
    const [p, q] = d < 0 ? [other, l] : [l, other];
    if (!length(p.runs) && !isList(p)) return { body: body.filter((x) => x !== p), sel: caret(q.id) };
    return { body: swap(body.filter((x) => x !== q), row(p.id, p.a, join(p.runs, q.runs))), sel: caret(p.id, length(p.runs)) };
  }
  /** Another look for the selected letters. `v` undefined takes it away. */
  function letters(body, sel, name, v, folded) {
    const now = pieces(body, sel, folded).filter((p) => p.from < p.to).map(({ l, from, to }) => row(l.id, l.a, join(slice(l.runs, 0, from), slice(l.runs, from, to).map((r) => run(r.t, look({ ...r.a, [name]: v }))), slice(l.runs, to))));
    return { body: swap(body, ...now), sel };
  }

  // ---- whole lines ------------------------------------------------------------------------------------------------------------

  /** Lines that go together with the one of the cursor: the whole list, or the text up to the next empty line. */
  function around(body, id) {
    const i = nth(body, id), l = body[i], same = (x) => x && x.a.is === l.a.is && (l.a.is || length(x.runs));
    if ((l.a.is && !isList(l)) || (!l.a.is && !length(l.runs))) return [l];
    let a = i, z = i;
    while (same(body[a - 1])) a--;
    while (same(body[z + 1])) z++;
    return body.slice(a, z + 1);
  }
  /** Makes lines a list, a heading or text again. With only a cursor, a list takes all lines that go together. */
  function setKind(body, sel, is, folded) {
    const own = shut(sel), list = F.LISTS.includes(is), all = own && (list || !is) ? around(body, sel.h.id) : own ? [get(body, sel.h.id)] : pieces(body, sel, folded).filter((p, i, l) => l.length === 1 || p.to > p.from || length(p.l.runs) === 0).map((p) => p.l);
    const off = !is || all.every((l) => l.a.is === is);
    return { body: swap(body, ...all.map((l) => row(l.id, off ? NORMAL : shape({ is, in: list ? l.a.in : undefined }), l.runs))), sel };
  }
  /** An item with everything that is indented under it. */
  function family(body, id) {
    const i = nth(body, id), out = [body[i]];
    for (let k = i + 1; k < body.length && isList(body[k]) && deep(body[k]) > deep(body[i]); k++) out.push(body[k]);
    return out;
  }
  /** Ticks an item and what is under it. If it is unticked, what it is under can't be done either. */
  function tick(body, id, done = !get(body, id).a.done) {
    const l = get(body, id), all = family(body, id).filter(isBox);
    if (!done) for (let i = nth(body, id) - 1, d = deep(l); d > 0 && i >= 0 && isBox(body[i]); i--) if (deep(body[i]) < d) { all.push(body[i]); d = deep(body[i]); }
    return swap(body, ...all.map((x) => row(x.id, shape({ ...x.a, done: done ? 1 : undefined }), x.runs)));
  }
  function indent(body, sel, d, folded) {
    const picked = pieces(body, sel, folded).map((p) => p.l).filter(isList), all = new Set();
    for (const l of picked) for (const x of shut(sel) ? family(body, l.id) : [l]) all.add(x);
    return { body: swap(body, ...[...all].map((l) => row(l.id, shape({ ...l.a, in: Math.max(0, Math.min(F.DEEP, deep(l) + d)) || undefined }), l.runs))), sel };
  }
  /** Puts an item, with what is under it, in front of another one or at the end of what `after` belongs to. `to` is how deep. */
  function move(body, id, { before, after }, to) {
    const mine = family(body, id), ids = new Set(mine.map((l) => l.id));
    if (ids.has(before) || ids.has(after)) return to === undefined ? body : swap(body, ...mine.map((l) => row(l.id, shape({ ...l.a, in: Math.max(0, Math.min(F.DEEP, deep(l) + to - deep(mine[0]))) || undefined }), l.runs)));
    const d = to === undefined ? 0 : to - deep(mine[0]), now = mine.map((l) => row(l.id, shape({ ...l.a, in: Math.max(0, Math.min(F.DEEP, deep(l) + d)) || undefined }), l.runs)), rest = body.filter((l) => !ids.has(l.id));
    const i = before ? nth(rest, before) : after ? nth(rest, after) + 1 : 0;
    return [...rest.slice(0, i), ...now, ...rest.slice(i)];
  }
  /** One step up or down with the keyboard, past the next item that is on the same side of the fold. */
  function shift(body, sel, d) {
    const id = sel.h.id, l = get(body, id), ids = new Set(family(body, id).map((x) => x.id)), seen = shown(body);
    const i = seen.findIndex((x) => x.id === id);
    let k = i + d;
    while (seen[k]?.id && ids.has(seen[k].id)) k += d;
    const to = seen[k];
    if (!to?.id || !!to.a.done !== !!l.a.done) return { body, sel };
    if (d < 0) return { body: move(body, id, { before: to.id }), sel };
    const all = family(body, to.id);
    return { body: move(body, id, { after: all[all.length - 1].id }), sel };
  }
  /** Lines from elsewhere, or several lines of text. The first goes on where the cursor is, and what was behind it follows the last. */
  function paste(body, sel, list, folded) {
    if (!list.length) return { body, sel };
    const out = remove(body, sel, folded), { id, at } = out.sel.h, i = nth(out.body, id), l = out.body[i], one = list.length === 1;
    const fresh = list.map((x) => row(lineId(), x.a, x.runs)), first = fresh[0], last = fresh[fresh.length - 1], tail = slice(l.runs, at);
    if (one) return { body: swap(out.body, row(id, l.a === NORMAL && !length(l.runs) ? first.a : l.a, join(slice(l.runs, 0, at), first.runs, tail))), sel: caret(id, at + length(first.runs)) };
    // Text that is put into a list becomes items of it.
    const as = (x) => (isList(l) && x.a === NORMAL && (length(l.runs) || first.a === NORMAL) ? shape({ ...l.a, done: undefined }) : x.a);
    const now = [row(id, length(l.runs) || (isList(l) && first.a === NORMAL) ? l.a : first.a, join(slice(l.runs, 0, at), first.runs)), ...fresh.slice(1, -1).map((x) => row(x.id, as(x), x.runs)), row(last.id, as(last), join(last.runs, tail))];
    return { body: [...out.body.slice(0, i), ...now, ...out.body.slice(i + 1)], sel: caret(last.id, length(last.runs)) };
  }
  const copy = (body, sel, folded) => pieces(body, sel, folded).map((p) => row(p.l.id, p.l.a, slice(p.l.runs, p.from, p.to)));

  // ---- what typing can mean -----------------------------------------------------------------------------------------------------

  /** "- " and the like at the start of a line. `head` is what is in front of the cursor, with the space. */
  function shorthand(head, a) {
    if (a.is) return a.is === 'bullet' && /^\[ ?\] $/.test(head) ? { is: 'check', in: a.in } : null;
    if (/^[-*+•] $/.test(head)) return { is: 'bullet' };
    if (/^(?:[-*] )?\[ ?\] $/.test(head)) return { is: 'check' };
    if (/^(?:[-*] )?\[[xX]\] $/.test(head)) return { is: 'check', done: 1 };
    if (/^1[.)] $/.test(head)) return { is: 'number' };
    return { '# ': { is: 'h1' }, '## ': { is: 'h2' } }[head] || null;
  }
  const MARKS = [['**', 'b'], ['__', 'b'], ['~~', 's'], ['*', 'i'], ['_', 'i']];
  /** **bold**, *italic* and ~~struck~~, once the last mark was typed. */
  function inline(body, { id, at }) {
    const l = get(body, id), t = plain(l.runs).slice(0, at);
    for (const [m, name] of MARKS) {
      if (!t.endsWith(m)) continue;
      const from = t.lastIndexOf(m, at - m.length - 1), mid = t.slice(from + m.length, at - m.length);
      if (from < 0 || !mid.trim() || mid !== mid.trim() || mid.length > 500 || (m.length === 1 && (t[from - 1] === m || mid.includes(m))) || (from && WORD.test(t[from - 1]))) continue;
      const a = slice(l.runs, 0, from), b = slice(l.runs, from + m.length, at - m.length).map((r) => run(r.t, look({ ...r.a, [name]: 1 }))), c = slice(l.runs, at);
      return { body: swap(body, row(id, l.a, join(a, b, c))), sel: caret(id, from + mid.length), look: name };
    }
    return null;
  }
  /** An address in front of the cursor, as { from, to, link }. */
  function address(body, { id, at }) {
    const t = plain(get(body, id).runs), m = /(^|[\s(])((?:https?:\/\/|www\.)[^\s<>"]{3,}[^\s<>"'.,;:!?)\]])$/i.exec(t.slice(Math.max(0, at - 2000), at)), link = m && F.link(/^www/i.test(m[2]) ? 'https://' + m[2] : m[2]);
    return link ? { from: at - m[2].length, to: at, link } : null;
  }
  /** Where the link around a place begins and ends. */
  function linkAt(body, { id, at }) {
    const l = get(body, id);
    let n = 0;
    for (let i = 0; i < l.runs.length; i++) {
      const from = n, link = l.runs[i].a.link;
      n += l.runs[i].t.length;
      if (!link) continue;
      while (l.runs[i + 1]?.a.link === link) n += l.runs[++i].t.length;
      if (at >= from && at <= n) return { from, to: n, link };
    }
    return null;
  }

  // ---- notes on the board ----------------------------------------------------------------------------------------------------------

  const find = (board, id) => board.notes.find((n) => n.id === id);
  /** Changes some notes. `fn` gives what is new about one, or nothing. */
  function patch(board, ids, fn, now = 0) {
    const all = new Set(ids);
    let any = false;
    const notes = board.notes.map((n) => {
      if (!all.has(n.id)) return n;
      const o = typeof fn === 'function' ? fn(n) : fn;
      if (!o || Object.entries(o).every(([k, v]) => F.equal(n[k], v))) return n;
      any = true;
      return { ...n, ...o, ...(now ? { at: now } : {}) };
    });
    return any ? { ...board, notes } : board;
  }
  const add = (board, ...notes) => ({ ...board, notes: [...notes, ...board.notes] });
  const drop = (board, ids) => { const all = new Set(ids); return { ...board, notes: board.notes.filter((n) => !all.has(n.id)) }; };
  /** Puts notes in front of another one, or behind it. */
  function arrange(board, ids, { before, after }) {
    const all = new Set(ids), mine = board.notes.filter((n) => all.has(n.id)), rest = board.notes.filter((n) => !all.has(n.id)), at = rest.findIndex((n) => n.id === (before || after));
    if (at < 0) return board;
    const i = before ? at : at + 1, notes = [...rest.slice(0, i), ...mine, ...rest.slice(i)];
    return notes.every((n, k) => n === board.notes[k]) ? board : { ...board, notes };
  }
  /** A copy with new ids, right behind the note it is of. */
  function twin(board, id, now) {
    const n = find(board, id), t = { ...n, id: F.newId(), body: n.body.map((l) => row(lineId(), l.a, l.runs)), media: n.media.map((m) => (m.draw ? { ...m, draw: F.newId() } : m)), pin: undefined, made: now, at: now }, i = board.notes.indexOf(n);
    return { board: { ...board, notes: [...board.notes.slice(0, i + 1), t, ...board.notes.slice(i + 1)] }, id: t.id };
  }
  const DAYS = 30, DAY = 864e5;
  /** Notes that were thrown away long enough ago. */
  const stale = (board, now) => board.notes.filter((n) => n.gone && now - n.gone > DAYS * DAY).map((n) => n.id);

  /** The id of a label. The same name gives the same id on every computer, so two people who make one don't get two. */
  function label(board, name) {
    name = F.labelName(name);
    if (!name) return null;
    const low = F.fold(name), had = [...board.labels].find(([, n]) => F.fold(n) === low);
    if (had) return { board, id: had[0] };
    let id = F.derive('label', low);
    if (board.labels.has(id)) id = F.newId();
    return { board: { ...board, labels: new Map([...board.labels, [id, name]]) }, id };
  }
  const setLabel = (board, ids, id, on, now) => patch(board, ids, (n) => ({ labels: F.some(on ? [...n.labels, id] : n.labels.filter((l) => l !== id)) }), now);
  function renameLabel(board, id, name) { name = F.labelName(name); return name && board.labels.get(id) !== name ? { ...board, labels: new Map([...board.labels, [id, name]]) } : board; }
  function dropLabel(board, id) {
    const labels = new Map(board.labels);
    labels.delete(id);
    return { ...patch(board, board.notes.filter((n) => n.labels.includes(id)).map((n) => n.id), (n) => ({ labels: F.some(n.labels.filter((l) => l !== id)) })), labels };
  }
  /** Labels as they are listed: by name, as people sort. */
  const labels = (board) => [...board.labels].sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }) || (a[0] < b[0] ? -1 : 1));

  N.edit = { shown, lines, numbers, caret, shut, get, nth, end, filled, inside, span, pieces, lookAt, common, textIn, remove, type, split, step, erase, letters, setKind, family, tick, indent, move, shift, paste, copy, shorthand, inline, address, linkAt, isBox, isList, deep,
    find, patch, add, drop, arrange, twin, stale, DAYS, label, setLabel, renameLabel, dropLabel, labels };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
