// Invitations, answers and free times, for Mail. These are plain functions: they take text or bytes and give text or bytes, and docs/CALENDAR.md describes them.
//
// What comes in an email comes from anybody. So nothing here changes a file by itself. It says what would happen, and has the bytes ready for when somebody says yes.
'use strict';

(() => {
const { DAY, MS, here, readIcs, writeIcs, cleanEvent, readFile, writeFile, stamped, windowName, facts, onDate, shown, datesOf, nextDate, whenWords, ruleWords, readRule, sameValue: same, whenOf, address, mod } = Calendar;
const div = Math.floor, FIELDS = ['title', 'place', 'notes', 'link', 'secret'];
const person = (p) => { const mail = address(p?.mail || ''); return mail ? { mail, ...(p.name && { name: String(p.name).slice(0, 400) }) } : null; };

/** The event as it is shown to somebody: the first date of it, or the one that it is about. */
function sample(e, zone = here()) {
  const keys = Object.keys(e.changed || {});
  return e.part ? shown(e, keys[0], zone) : shown(e, null, zone);
}
const about = (e, clock) => { const s = sample(e); return { title: s.e.title || '', when: whenWords(s, { clock }), repeats: e.repeat && !e.part ? ruleWords(e.repeat, facts(e).start) : '', place: s.e.place || '' }; };
const whole = (a) => a.when + (a.repeats && `, ${a.repeats[0].toLowerCase()}${a.repeats.slice(1)}`);

/** What an invitation, a change, a cancellation or an answer in an email says, or null. */
function invitation(ics) {
  let r;
  try { r = readIcs(ics, { keepCancelled: true, home: here() }); } catch { return null; }
  const events = r.calendars.flatMap((c) => c.events), e = events[0], raw = e && r.raw.find((x) => x.uid === e.id);
  if (!e || events.length > 50) return null;
  const s = sample(e), v = s.e, method = r.method, date = e.part ? Object.keys(e.changed)[0] : null, seq = Math.max(...r.raw.filter((x) => x.uid === e.id).map((x) => x.seq)), moment = Math.max(...r.raw.filter((x) => x.uid === e.id).map((x) => x.moment));
  const all = v.guests || e.guests || {}, by = v.by || e.by || null, list = Object.entries(all).map(([mail, g]) => ({ mail, name: g.name || '', answer: g.answer || 'open' }));
  const kind = method === 'REQUEST' ? (seq > 0 ? 'change' : 'invitation') : method === 'CANCEL' ? 'cancellation' : method === 'REPLY' ? 'answer' : 'event';
  if (kind === 'answer' && list.length !== 1) return null;
  const words = kind === 'answer' ? raw?.said || Object.values(all)[0].words || '' : '';
  return {
    kind, uid: e.id, seq, stamp: moment, title: v.title || '', place: v.place || '', notes: Calendar.plainNotes(v.notes || ''), link: v.link || '', day: s.day, from: Math.round(s.from * MS), to: Math.round(s.to * MS),
    when: whenWords(s), repeats: e.repeat ? ruleWords(e.repeat, facts(e).start) : '', date, by: by && { mail: by.mail || '', name: by.name || '' }, guests: list,
    who: kind === 'answer' ? { mail: list[0].mail, name: list[0].name, answer: list[0].answer, words } : null, events,
  };
}

/** The .ics text of an answer. */
function answer(inv, me, how, words) {
  const e = inv?.events?.[0] && cleanEvent(inv.events[0]), who = person(me);
  if (!e || !who || !['yes', 'maybe', 'no'].includes(how)) throw new Error('This can’t be answered.');
  const listed = (e.guests || Object.values(e.changed || {})[0]?.guests || {})[who.mail], g = { [who.mail]: { ...(who.name || listed?.name ? { name: who.name || listed.name } : {}), ...(listed?.may && { may: true }), answer: how } };
  // Only what says which event it is. What the invitation brought along doesn't go back.
  const bare = (x) => { const y = {}; for (const k of ['id', 'uid', 'at', 'to', 'zone', 'toZone', 'title', 'by', 'seq']) if (x[k] !== undefined) y[k] = x[k]; return y; };
  const only = e.part ? { ...bare(e), part: true, changed: Object.fromEntries(Object.entries(e.changed).map(([k, c]) => [k, bare(c)])) } : { ...bare(e), repeat: e.repeat };
  let s = writeIcs([cleanEvent(only)], { method: 'REPLY', mail: true, guests: g, by: e.by || Object.values(e.changed || {})[0]?.by });
  s = s.replace(/;RSVP=TRUE/g, '').replace(/(^|\r\n)STATUS:[A-Z]+/g, '');
  if (words) s = s.replace(/\r\nEND:VEVENT/, () => `\r\n${Calendar.icsParts.fold(`COMMENT:${String(words).slice(0, 2000).replace(/[\u0000-\u0009\u000b-\u001f]/g, '').replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n')}`)}\r\nEND:VEVENT`);
  return s;
}
/** The guests of an event as the file has them, or those of a list. */
function guestsOf(e, list) {
  if (!list) return e.guests || {};
  const out = {};
  for (const g of list) { const p = person(g); if (p) out[p.mail] = { ...e.guests?.[p.mail], ...(p.name && { name: p.name }) }; }
  return out;
}
function send(e, me, list, o) {
  const x = cleanEvent(e), who = person(me);
  if (!x || !who) throw new Error('This event can’t be sent.');
  // A colour, a reminder and other people's leftovers are nobody else's business.
  const own = ({ color, remind, more, others, mine, ...rest }) => rest, changed = x.changed && Object.fromEntries(Object.entries(x.changed).map(([k, c]) => [k, own(c)]));
  const y = cleanEvent({ ...own(x), more: x.more?.filter((l) => /^(CONFERENCE|X-GOOGLE-CONFERENCE|GEO)[;:]/i.test(l)), changed }), guests = guestsOf(x, list), by = who;
  delete guests[who.mail];
  return writeIcs([y], { mail: true, by, guests: { [who.mail]: { ...(who.name && { name: who.name }), answer: 'yes' }, ...guests }, ...o });
}
const invite = (e, me, guests) => send(e, me, guests, { method: 'REQUEST' });
/** Calls an event off. `date` is a single date of one that repeats. */
const cancel = (e, me, guests, date) => send(cleanEvent({ ...e, seq: (e.seq || 0) + 1 }) || e, me, guests, { method: 'CANCEL', cancel: true, ...(date && { only: date }) });

/** Finds an event by its UID, and in the calendar of somebody's own first. */
function find(d, uid) { const e = d.events.get(uid); if (e) return e; for (const x of d.events.values()) if (x.uid === uid) return x; return null; }
const event = (bytes, uid) => find(readFile(bytes), uid);

/** What would happen to a file. See docs/CALENDAR.md. */
function withInvitation(bytes, inv, how = null, { sender, me, calendar } = {}) {
  const nothing = (why, say, sure = true) => ({ does: 'nothing', why, sure, say, before: old ? about(old) : null, after: null, bytes: null });
  let old = null, d;
  const x = inv?.events?.[0] && cleanEvent(inv.events[0]);
  if (!x) return nothing('broken', 'This invitation can’t be read.');
  d = readFile(bytes); old = find(d, x.id);
  const from = address(sender || ''), date = x.part ? Object.keys(x.changed)[0] : null, one = date && x.changed[date], by = one?.by || x.by, maker = by?.mail, title = `“${sample(old && !date ? old : x).e.title || 'No title'}”`, who = person(me)?.mail;
  const name = by?.name || maker || 'somebody', sure = !!from && from === maker, seq = inv.seq || 0, moment = inv.stamp || 0;
  const stamps = (e, k) => { const c = k ? e.changed?.[k] : null; return { seq: Math.max(c?.seq || 0, k && c ? 0 : e.seq || 0), stamp: c?.stamp || (k ? 0 : e.stamp || 0) }; };
  const put = (does, e, say, more = {}) => { const id = old ? old.id : e.id, ev = cleanEvent({ ...e, id, uid: old?.uid }), n = { ...d, events: new Map(d.events).set(id, ev) }; return { does, why: null, sure, say, before: old ? about(old) : null, after: about(date ? { ...ev, part: true, changed: { [date]: ev.changed?.[date] || {} } } : ev), bytes: writeFile(stamped(n, windowName())), ...more }; };

  if (inv.kind === 'answer') {
    const g = inv.who.mail, mine = !old ? null : date ? onDate(old, date).guests : old.guests;
    if (!old) return nothing('unknown', 'This is an answer to an event that isn’t in your calendar.');
    if (from && from !== g) return nothing('stranger', `This email is from ${from}, but the answer in it is said to be from ${g}.`, false);
    if (!mine?.[g]) return nothing('stranger', `${inv.who.name || g} isn’t on the list of guests for ${title}.`);
    if (seq < (old.seq || 0)) return nothing('older', `${title} was changed after this answer was written.`);
    if ((mine[g].stamp || 0) > moment) return nothing('older', `${inv.who.name || g} has sent a newer answer already.`);
    const next = { ...mine, [g]: { ...mine[g], answer: inv.who.answer === 'open' ? undefined : inv.who.answer, stamp: moment || undefined, ...(inv.who.words && { words: inv.who.words.slice(0, 2000) }) } };
    if (same(cleanEvent({ ...old, guests: next }), cleanEvent({ ...old, guests: mine }))) return nothing('same', `This answer is in your calendar already.`);
    const e = date ? { ...old, changed: { ...old.changed, [date]: { ...old.changed?.[date], guests: next } } } : { ...old, guests: next };
    return { ...put('answer', cleanEvent(e), `${inv.who.name || g} ${{ yes: 'is coming to', maybe: 'may come to', no: 'isn’t coming to', open: 'hasn’t decided about' }[inv.who.answer]} ${title}.`), sure: from === g };
  }

  // Who made it is written in the file since the first invitation. An event of one's own has nobody else there.
  if (old) {
    const owner = old.by?.mail;
    if (!owner || owner === who) { if (maker !== owner || !from || from !== owner) return nothing('stranger', `${title} is an event of your own, and ${from || name} can’t change it.`, false); }
    else if (maker !== owner || (from && from !== owner)) return nothing('stranger', `${title} is from ${old.by.name || owner}. This email is from ${from || maker || 'somebody else'}, who can’t change it.`, false);
  }
  if (inv.kind === 'cancellation') {
    if (!old) return nothing('unknown', `${title} isn’t in your calendar, so there is nothing to cancel.`);
    const was = stamps(old, date);
    if (seq < was.seq || (seq === was.seq && moment && moment < was.stamp)) return nothing('older', `This is older than what your calendar has about ${title}.`);
    if (date ? onDate(old, date).state === 'cancelled' || old.skip?.includes(date) : old.state === 'cancelled') return nothing('same', `${title} is cancelled in your calendar already.`);
    const off = { state: 'cancelled', ...(seq && { seq }), ...(moment && { stamp: moment }) };
    const s = date ? shown(old, date, here()) : null;
    return put('cancel', date ? { ...old, changed: { ...old.changed, [date]: { ...old.changed?.[date], ...off } } } : { ...old, ...off }, date ? `${name} has cancelled ${title} on ${Calendar.dayWords(div(s.a / DAY), Calendar.LONG)}. The other dates stay.` : `${name} has cancelled ${title}. It stays in your calendar, crossed out, until you delete it.`);
  }

  const answered = how ? { mine: how } : {};
  const mark = (guests) => (who && guests?.[who] && how ? { ...guests, [who]: { ...guests[who], answer: how } } : guests);
  if (!old) {
    const cal = calendar && d.cals.has(calendar) ? calendar : d.cals.has(d.head.home) ? d.head.home : [...d.cals.values()].sort((a, b) => (a.order || 0) - (b.order || 0))[0]?.cal || 'home';
    const e = { ...x, cal, remind: d.head.remind?.length ? d.head.remind : x.remind, more: x.more, stamp: moment || undefined, seq: seq || undefined, ...(x.part ? {} : { ...answered, mine: how || (x.guests ? 'open' : undefined), guests: mark(x.guests) }) };
    if (date) e.changed = Object.fromEntries(Object.entries(x.changed).map(([k, c]) => [k, { ...c, mine: how || 'open', guests: mark(c.guests) || undefined, stamp: moment || undefined }]));
    return put('add', e, `This puts ${title} into your calendar, ${whole(about(x))}.${sure || inv.kind === 'event' ? '' : from ? ` The email is from ${from}, and the invitation is said to be from ${name}.` : ''}`);
  }
  const was = old.part && !date ? { seq: 0, stamp: 0 } : stamps(old, date); // of all the dates nothing was known until now
  if (seq < was.seq || (seq === was.seq && moment && moment < was.stamp)) return nothing('older', `This is older than what your calendar has about ${title}.`);
  // What somebody has set for themselves stays: the calendar, the colour, the reminders and what they wrote beside it.
  let e;
  if (date) {
    const c = {};
    for (const [k, v] of Object.entries(x.changed)) { const p = old.changed?.[k] || {}, usual = onDate({ ...old, changed: undefined }, k), full = onDate(x, k), n = { ...v, ...whenOf(full), mine: how || p.mine || usual.mine, stamp: moment || undefined }; for (const f of [...FIELDS, 'guests', 'by', 'free', 'state']) n[f] = f === 'state' && full.state === 'cancelled' ? 'cancelled' : same(full[f], usual[f]) ? undefined : full[f] ?? null; if (n.guests) n.guests = mark(n.guests); for (const f of ['color', 'remind']) n[f] = p[f]; delete n.more; if (same(whenOf(usual), whenOf(n))) for (const f of Calendar.WHEN) delete n[f]; c[k] = n; }
    e = { ...old, changed: { ...old.changed, ...c }, skip: old.skip?.filter((k) => !c[k]), part: old.part };
  } else {
    const moved = !same(whenOf(old), whenOf(x)) || !same(old.repeat, x.repeat);
    e = { ...x, cal: old.cal, color: old.color, remind: old.remind, more: x.more || old.more, others: old.others, mine: how || (moved ? 'open' : old.mine || 'open'), stamp: moment || undefined, seq: seq || undefined, guests: mark(x.guests), part: undefined };
    // Dates that were known only by themselves until now stay as they were changed.
    if (old.part) e.changed = { ...x.changed, ...old.changed };
  }
  const next = cleanEvent({ ...e, id: old.id, uid: old.uid }), bare = (v) => { const { stamp, seq, ...rest } = v; return { ...rest, changed: v.changed && Object.fromEntries(Object.entries(v.changed).map(([k, { stamp: a, seq: b, ...c }]) => [k, c])) }; };
  if (same(bare(next), bare(old))) return nothing('same', `${title} is in your calendar already, just as it is here.`);
  const a = about(date ? { ...old, part: true, changed: { [date]: old.changed?.[date] || {} } } : old), z = about(date ? { ...next, part: true, changed: { [date]: next.changed[date] } } : next), bits = [];
  if (a.when !== z.when || a.repeats !== z.repeats) bits.push(`moves ${title} to ${a.repeats === z.repeats ? z.when : whole(z)}`);
  if (a.title !== z.title) bits.push(`calls it “${z.title || 'No title'}”`);
  if (a.place !== z.place) bits.push(z.place ? `sets the place to ${z.place}` : 'takes the place away');
  return { ...put('change', next, bits.length ? `This ${Calendar.listWords(bits)}.` : how && how !== old.mine ? `Your answer to ${title} is kept as ${how}.` : `This changes the details of ${title}.`), before: a, after: z };
}

/** Whether somebody is free between two times in milliseconds, and what there is if not. */
function free(bytes, from, to, { except } = {}) {
  const d = bytes instanceof Uint8Array ? readFile(bytes) : bytes, a = Number(from) / MS, b = Number(to) / MS, zone = d.head.zone || here(), busy = [], days = [], lo = div(Calendar.toWall(zone, a) / DAY) - 1, hi = div(Calendar.toWall(zone, b) / DAY) + 2;
  if (!isFinite(a) || !isFinite(b) || b < a || b - a > 400 * DAY) return { free: true, busy, days };
  for (const e of d.events.values()) {
    if (except && (e.id === except || e.uid === except)) continue;
    for (const s of datesOf(e, lo, hi, zone)) {
      if (!(s.from < b && s.to > a) || s.e.state === 'cancelled' || s.e.mine === 'no') continue;
      const say = { title: s.e.title || 'No title', from: Math.round(s.from * MS), to: Math.round(s.to * MS), when: whenWords(s, { clock: d.head.clock }) };
      // A whole day only counts if it says so, as most of them are birthdays and holidays.
      if (s.day) { days.push({ ...say, busy: !s.e.free }); if (!s.e.free) busy.push(say); } else if (!s.e.free) busy.push(say);
    }
  }
  busy.sort((x, y) => x.from - y.from); days.sort((x, y) => x.from - y.from);
  return { free: !busy.length, busy: busy.slice(0, 100), days: days.slice(0, 100) };
}

Object.assign(Calendar, { invitation, answer, invite, cancel, withInvitation, free, event, findEvent: find });
if (typeof module !== 'undefined') module.exports = Calendar;
})();
