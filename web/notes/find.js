// Which notes are shown: the places, finding, filters and reminders. Nothing here touches the page.
'use strict';
(() => {
  const N = typeof module !== 'undefined' ? require('./edit.js') : Notes, F = N.format;

  // ---- reminders ---------------------------------------------------------------------------------------------------------

  const two = (n) => String(n).padStart(2, '0');
  /** A Date as the time on the clock, and back. */
  const toClock = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
  const fromClock = (s) => { const [y, m, d, h, i] = s.split(/[-T:]/).map(Number); return new Date(y, m - 1, d, h, i); };
  const isDue = (n, now) => !!n.remind && !n.remind.done && !n.gone && fromClock(n.remind.at) <= now;
  /** The next time after `now` for something that comes again. The 31st is the last day in shorter months. */
  function next(remind, now) {
    const from = fromClock(remind.at), day = from.getDate(), at = (k) => {
      const d = new Date(from);
      if (remind.every === 'day') d.setDate(day + k); else if (remind.every === 'week') d.setDate(day + 7 * k);
      else { d.setDate(1); d.setMonth(from.getMonth() + (remind.every === 'year' ? 12 * k : k)); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
      return d;
    };
    const each = { day: 1, week: 7, month: 31, year: 366 }[remind.every];
    if (!each) return null;
    let k = Math.max(1, Math.floor((now - from) / 864e5 / each) - 1);
    while (at(k) <= now) k++;
    return toClock(at(k));
  }
  /** What a reminder is after somebody said that it is done. */
  function done(remind, now) { const at = next(remind, now); return at ? { ...remind, at } : { ...remind, done: 1 }; }
  /** The soonest time that is still to come, to look again then. */
  function soonest(board, now) { let t = Infinity; for (const n of board.notes) if (n.remind && !n.remind.done && !n.gone) { const x = fromClock(n.remind.at).getTime(); if (x > now && x < t) t = x; } return t; }
  /** Times that are often wanted, as [name, time]. */
  function usual(now) {
    const at = (days, h) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d; }, out = [];
    if (now.getHours() < 17) out.push(['This evening', at(0, 18)]); else if (now.getHours() < 20) out.push(['Later today', at(0, 21)]);
    out.push(['Tomorrow morning', at(1, 8)], ['Next Monday', at((8 - now.getDay()) % 7 || 7, 8)]);
    return out;
  }

  // ---- finding ------------------------------------------------------------------------------------------------------------

  const KINDS = { check: (f) => f.boxes > 0, pic: (f) => f.pics, draw: (f) => f.draws, link: (f) => f.links };
  const terms = (q) => F.fold(q).split(/\s+/).filter(Boolean).slice(0, 12);
  /** Every word has to be somewhere in the note, in its title, its text or the names of its labels. */
  function has(board, n, words) {
    if (!words.length) return true;
    const f = F.factsOf(n).folded;
    let names;
    return words.every((w) => f.includes(w) || (names ??= n.labels.map((l) => F.fold(board.labels.get(l) || '')).join('\n')).includes(w));
  }
  /** Where the words are in a text, as pairs of from and to, in order and without gaps between two that touch. */
  function marks(text, words) {
    if (!words.length || !text) return [];
    const f = F.fold(text), all = [];
    for (const w of words) for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) all.push([i, i + w.length]);
    all.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [a, z] of all) { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], z); else out.push([a, z]); }
    return out;
  }
  /** What is looked at: `view` is notes, remind, away, gone or label, and the rest narrows it down. */
  const start = () => ({ view: 'notes', label: null, q: '', color: null, kind: null, tag: null });
  const narrowed = (s) => !!(s.q.trim() || s.color || s.kind || s.tag);
  /** The notes to show, as groups with a name: [{ key, name, notes }]. */
  function groups(board, s, now) {
    const words = terms(s.q), few = narrowed(s);
    const fits = (n) => (!s.color || (n.color || 'none') === s.color) && (!s.kind || (s.kind === 'remind' ? !!n.remind : KINDS[s.kind]?.(F.factsOf(n)))) && (!s.tag || n.labels.includes(s.tag)) && has(board, n, words);
    const all = few ? board.notes.filter(fits) : board.notes, out = [], put = (key, name, notes) => { if (notes.length) out.push({ key, name, notes }); };
    if (s.view === 'gone') put('gone', '', all.filter((n) => n.gone).sort((a, b) => b.gone - a.gone));
    else if (s.view === 'remind') {
      const by = (a, b) => (a.remind.at < b.remind.at ? -1 : a.remind.at > b.remind.at ? 1 : 0), l = all.filter((n) => n.remind && !n.gone), today = new Date(now); today.setHours(24, 0, 0, 0);
      put('due', 'Due', l.filter((n) => isDue(n, now)).sort(by));
      const later = l.filter((n) => !n.remind.done && !isDue(n, now)).sort(by);
      put('today', 'Today', later.filter((n) => fromClock(n.remind.at) < today)); put('later', 'Later', later.filter((n) => fromClock(n.remind.at) >= today));
      put('done', 'Done', l.filter((n) => n.remind.done).sort((a, b) => -by(a, b)));
    } else if (s.view === 'away' && !few) put('away', '', all.filter((n) => n.away && !n.gone));
    else {
      const l = all.filter((n) => !n.gone && (s.view !== 'label' || n.labels.includes(s.label))), here = l.filter((n) => !n.away), pins = here.filter((n) => n.pin), rest = here.filter((n) => !n.pin), away = few || s.view === 'label' ? l.filter((n) => n.away) : [];
      put('pin', 'Pinned', pins); put('notes', pins.length ? 'Others' : '', rest); put('away', 'Archive', away);
    }
    return out;
  }

  N.find = { toClock, fromClock, isDue, next, done, soonest, usual, terms, has, marks, start, narrowed, groups };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
