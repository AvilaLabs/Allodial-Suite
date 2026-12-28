// What a slide show does next: the order, what is loaded when, what stays in memory, and what happens if something is late.
// Times are milliseconds that somebody gives, so a whole day can be tried in a second. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, { order } = F, DAY = 86400;

// ---- how fast the bytes come ---------------------------------------------------------------------------------------------

/**
 * Measures how fast files arrive, over all that are on their way together. `speed` is what can be relied on, in bytes for each
 * millisecond. If the speed jumps about, that is well below the middle.
 */
class Rate {
  constructor() { Object.assign(this, { mean: 0, off: 0, n: 0, active: 0, bytes: 0, busy: 0, last: 0 }); }
  tick(now) { if (this.active) this.busy += Math.max(0, Math.min(now - this.last, 60000)); this.last = now; }
  begin(now) { this.tick(now); this.active++; }
  end(now) { this.tick(now); this.active = Math.max(0, this.active - 1); }
  got(bytes, now) {
    this.tick(now); this.bytes += bytes;
    if (this.busy < 800) return;
    const v = this.bytes / this.busy, a = 1 - Math.exp(-this.busy / 8000);
    if (this.n++) { this.off += a * (Math.abs(v - this.mean) - this.off); this.mean += a * (v - this.mean); } else { this.mean = v; this.off = v / 3; }
    this.bytes = this.busy = 0;
  }
  speed(now = this.last) {
    const s = this.n ? Math.max(this.mean - 1.2 * this.off, this.mean / 4) : 400, busy = this.busy + (this.active ? Math.max(0, Math.min(now - this.last, 60000)) : 0);
    return Math.max(1, busy > 3000 ? Math.min(s, this.bytes / busy) : s); // nothing has come for a while
  }
}

// ---- the plan ------------------------------------------------------------------------------------------------------------

const AHEAD = 3, LONGEST = 240, LARGE = 8e6, HOUR = 3600000;
/** How much may be in memory. Browsers say how much the computer has, but never more than 8. */
const room = (gigabytes) => (gigabytes && gigabytes <= 2 ? 120e6 : gigabytes && gigabytes <= 4 ? 200e6 : 300e6);
/** What has a line of its own, so that no picture waits for it. */
const heavy = (x) => !!x.video || x.size > LARGE;
/** The largest file that is fetched for a slide show. */
const largest = (limit) => limit * 2 / 3;

/**
 * What of some pictures can be in a slide show, each only once if there are exact copies of it.
 * `large` are left out as they don't fit into memory, and `broken` as this browser can't show them.
 */
function fit(items, { films = 0 } = {}, limit = room()) {
  const good = [], large = [], broken = [], had = new Set();
  for (const it of items) {
    if (it.video && films < 0) continue;
    const key = it.is && it.size ? `${it.is} ${it.size}` : null;
    if (key && had.has(key)) continue;
    if (key) had.add(key);
    if (it.fact?.none === P.NONE.damaged || it.fact?.none === P.NONE.unknown) broken.push(it); else if (it.size > largest(limit)) large.push(it); else good.push(it);
  }
  return { good, large, broken };
}

/**
 * `items` are { id, t, k, size, video, long, tall, moves }. `t` is when it was taken, `k` where it stands, `long` the seconds of a video.
 * `set` is { secs, order, films, pairs, again } as in the file, and `wide` says if two upright ones fit side by side.
 */
class Plan {
  constructor({ items = [], set = {}, wide = true, limit = 300e6, rnd = Math.random, first = null } = {}) {
    Object.assign(this, { set, wide, limit, rnd, rate: new Rate(), items: new Map(), have: new Map(), loading: new Map(), bad: new Map(), coming: [], now: null, past: [], recent: [], seen: new Set(), round: 0, shownRound: 0, bag: [], row: [], at: 0, mark: null, early: new Set(), dry: false, down: 0, wait: 0, turns: 0, first });
    for (const x of items) this.items.set(x.id, { ...x });
    this.again();
  }

  // ---- in which order ------------------------------------------------------------------------------------------------------

  get mixed() { return this.set.order === 'mixed'; }
  before(a, b) { return this.set.order === 'new' ? b.t - a.t || order(b.id, a.id) : a.k - b.k || order(a.id, b.id); }
  /** Plans from what is on the screen, with what wasn't there in this round. */
  again() {
    this.coming = []; this.dry = false; this.round = this.shownRound;
    this.recent = this.past.slice(-50).concat(this.now ? [this.now] : []).flatMap((s) => s.ids).slice(-50);
    if (this.mixed) { this.bag = [...this.items.keys()].filter((id) => !this.seen.has(id)); this.row = []; } else { this.bag = []; this.sort(); }
    if (this.first && this.items.has(this.first)) {
      const x = this.items.get(this.first);
      if (this.mixed) this.bag = this.bag.filter((id) => id !== x.id); else this.at = this.row.indexOf(x) + 1;
      this.coming.push(this.slot([x.id, this.partner(x)]));
    }
  }
  sort() {
    this.row = [...this.items.values()].sort((a, b) => this.before(a, b));
    const i = this.mark ? this.row.findIndex((x) => this.before(x, this.mark) > 0) : 0;
    this.at = i < 0 ? this.row.length : i;
  }
  plain(x) { return !!x && !x.video && !x.moves && !this.bad.has(x.id); }
  /** Something to stand beside an upright picture. */
  partner(x) {
    if (!this.set.pairs || !this.wide || !x.tall || !this.plain(x)) return null;
    const fits = (y) => y !== x && y?.tall && this.plain(y);
    if (this.mixed) {
      const near = new Set(this.recent.slice(-this.gap));
      for (let n = 0; n < 40 && this.bag.length; n++) { const i = Math.floor(this.rnd() * this.bag.length), y = this.items.get(this.bag[i]); if (fits(y) && !near.has(y.id)) { this.take_(i); return y.id; } }
      return null;
    }
    const y = this.row[this.at];
    if (!fits(y) || this.early.has(y.id)) return null;
    this.at++;
    return y.id;
  }
  take_(i) { const id = this.bag[i], last = this.bag.pop(); if (i < this.bag.length) this.bag[i] = last; return id; }
  get gap() { return Math.min(50, Math.floor(this.items.size / 3)); }
  /** The next one, or null if everything was there and it isn't to go round again, or if nothing can be shown. */
  draw() { for (let n = 0; n <= 2 * this.items.size; n++) { const id = this.draw1(); if (id === null || !this.bad.has(id)) return id; } return null; }
  draw1() {
    if (!this.items.size) return null;
    if (this.mixed) {
      if (!this.bag.length) { if (!this.set.again) return null; this.round++; this.bag = [...this.items.keys()]; }
      // At the seam of two rounds nothing comes back at once.
      const near = new Set(this.gap ? this.recent.slice(-this.gap) : []);
      let i = Math.floor(this.rnd() * this.bag.length);
      for (let n = 0; n < 30 && near.has(this.bag[i]); n++) i = Math.floor(this.rnd() * this.bag.length);
      if (near.has(this.bag[i])) i = Math.max(0, this.bag.findIndex((id) => !near.has(id)));
      return this.take_(i);
    }
    for (let n = 0; n <= 2 * this.row.length; n++) {
      if (this.at >= this.row.length) { if (!this.set.again) return null; this.round++; this.at = 0; }
      const x = this.row[this.at++];
      if (!this.early.delete(x.id)) return x.id; // it was there out of its turn, when it was new
    }
    return null;
  }
  slot(ids) { return { ids: ids.filter(Boolean), round: this.round }; }
  /** How long something is there, in milliseconds. */
  lasts(s) {
    const x = this.items.get(s.ids[0]), secs = this.set.secs || 7;
    if (!x) return 0;
    if (x.video) { const long = x.long > 0 ? x.long : 20; return 1000 * (this.set.films > 0 ? Math.min(this.set.films, long) : long); }
    return 1000 * (x.loop > 0 ? Math.max(1, Math.ceil(secs / x.loop - 1e-6)) * x.loop : secs);
  }
  /** Looks ahead for as long as the largest file could take. */
  fill(now) {
    if (this.dry) return;
    let most = 0; for (const x of this.items.values()) if (x.size > most) most = x.size;
    const far = 30000 + 2 * most / this.rate.speed(now); let sum = this.coming.reduce((n, s) => n + this.lasts(s), 0);
    while (this.coming.length < LONGEST && (this.coming.length < 2 * AHEAD || sum < far)) {
      const id = this.draw(); if (id === null) { this.dry = true; break; }
      const s = this.slot([id, this.partner(this.items.get(id))]);
      this.recent.push(...s.ids); if (this.recent.length > 100) this.recent = this.recent.slice(-50);
      this.coming.push(s); sum += this.lasts(s);
    }
  }

  // ---- what changes meanwhile ------------------------------------------------------------------------------------------------

  /** The pictures as they are now. What is new shows up soon, one after every other, and what is gone goes. */
  update(items) {
    const old = this.items, fresh = []; this.items = new Map();
    let moved = items.length !== old.size;
    for (const x of items) { const y = old.get(x.id), z = { ...x, ...(y && y.is === x.is && { loop: y.loop, long: x.long || y.long, moves: x.moves || y.moves }) }; if (!y) fresh.push(x.id); else if (y.t !== x.t || y.k !== x.k) moved = true; if (y && y.is !== x.is) { this.have.delete(x.id); this.bad.delete(x.id); } this.items.set(x.id, z); }
    const there = (s) => ({ ...s, ids: s.ids.filter((id) => this.items.has(id)) });
    for (const id of this.have.keys()) if (!this.items.has(id) && !this.now?.ids.includes(id)) this.have.delete(id);
    if (moved || fresh.length) {
      this.coming = this.coming.map(there).filter((s) => s.ids.length); this.past = this.past.map(there).filter((s) => s.ids.length);
      if (this.mixed) this.bag = this.bag.filter((id) => this.items.has(id));
      else { const last = this.coming.findLast((s) => !s.fresh && !s.old), end = last && this.items.get(last.ids.at(-1)); this.sort(); if (end) { const i = this.row.findIndex((x) => this.before(x, end) > 0); this.at = i < 0 ? this.row.length : i; } }
    }
    const first = !old.size, soon = first ? [] : fresh.slice(0, 100);
    soon.forEach((id, i) => { this.coming.splice(Math.min(this.coming.length, 1 + 2 * i), 0, { ids: [id], round: this.shownRound, fresh: true }); if (!this.mixed && this.row.findIndex((x) => x.id === id) >= this.at) this.early.add(id); });
    if (this.mixed) this.bag.push(...(first ? fresh : fresh.slice(100)));
    if (fresh.length) this.dry = false;
  }
  /** Other settings. What was there in this round isn't there again. */
  change(set, wide = this.wide) {
    const was = this.set, w = this.wide; this.set = set; this.wide = wide; if (this.now) this.first = null;
    if (was.order !== set.order) { this.mark = this.now ? this.items.get(this.now.ids.at(-1)) || null : null; this.early.clear(); }
    if (was.order !== set.order || !was.pairs !== !set.pairs || w !== wide || !was.again !== !set.again) this.again();
  }

  // ---- loading ---------------------------------------------------------------------------------------------------------------

  get used() { let n = 0; for (const h of this.have.values()) n += h.bytes; for (const l of this.loading.values()) n += l.size; return n; }
  /** When each one is needed next, as its place among those that come. */
  uses() { const m = new Map(); this.coming.forEach((s, i) => { for (const id of s.ids) if (!m.has(id)) m.set(id, i); }); return m; }
  /**
   * What is to be fetched now. Pictures and large files go side by side, or a long video would hold up all pictures. Each is begun
   * when the time that it needs, and the time for what goes before it, is all that is left, with a margin. `end` is when what is on
   * the screen is over.
   */
  want(now, end) { // pictures don't rely on a video that isn't there yet, as they come instead of it
    for (const [id, b] of this.bad) if (now > b.until) this.bad.delete(id);
    if (now < this.down) return [];
    this.fill(now);
    const out = [], speed = this.rate.speed(now), uses = this.uses(); let both = 0;
    let small = 0, n = 0; for (const s of this.coming.slice(0, 12)) for (const id of s.ids) { const x = this.items.get(id); if (x && !heavy(x)) { n++; if (!this.have.has(id)) small += x.size; } }
    const eaten = n ? small / (n * 1000 * (this.set.secs || 7)) : 0;
    for (const large of [false, true]) {
      if (large && !this.now && (out.length || this.loading.size) && !this.first) continue; // the first picture has the line for itself
      if ([...this.loading.values()].some((l) => l.heavy === large)) continue;
      const v = large ? Math.max(speed - eaten, speed / 3) : speed / 2; let start = Math.max(end, now), need = 0, first = null, asked = new Set(out), passed = 0;
      for (let i = 0; i < this.coming.length; i++) {
        const s = this.coming[i], absent = heavy(this.items.get(s.ids[0]) || {}) && !this.have.has(s.ids[0]); let due = false;
        for (const id of s.ids) {
          const x = this.items.get(id); if (!x || this.have.has(id) || this.loading.has(id) || this.bad.has(id) || asked.has(id) || heavy(x) !== large) continue;
          asked.add(id); need += x.size / v; first ??= id;
          if (passed < AHEAD || now + need * 1.5 + 4000 >= start) due = true;
        }
        if (due) break;
        if (large || !absent) { start += this.lasts(s); passed++; } if (i === this.coming.length - 1) first = null;
      }
      if (first !== null && this.space(both + this.items.get(first).size, uses.get(first), uses)) { out.push(first); both += this.items.get(first).size; }
    }
    return out;
  }
  /** Makes room by letting go of what is needed last, but of nothing that is needed before the one that wants to come in. */
  space(size, place, uses = this.uses()) {
    let used = this.used; if (used + size <= this.limit) return true;
    const go = [];
    for (const [id, h] of this.rest(uses)) { if (used + size <= this.limit) break; if ((uses.get(id) ?? Infinity) <= place) break; go.push(id); used -= h.bytes; }
    if (used + size > this.limit) return false;
    for (const id of go) this.have.delete(id);
    return true;
  }
  /** What could go, the one that is needed last first. */
  rest(uses) { return [...this.have].filter(([id]) => !this.now?.ids.includes(id)).sort(([a, x], [b, y]) => { const [i, j] = [uses.get(a) ?? Infinity, uses.get(b) ?? Infinity]; return i === j ? x.shown - y.shown : j - i; }); }
  begin(id, now) { const x = this.items.get(id); this.loading.set(id, { size: x?.size || 0, got: 0, heavy: !!x && heavy(x) }); this.rate.begin(now); }
  /** `p` is how much of it is there, from 0 to 1. */
  progress(id, p, now) { const l = this.loading.get(id); if (!l) return; const got = Math.max(l.got, Math.min(1, p) * l.size); this.rate.got(got - l.got, now); l.got = got; }
  arrived(id, now) { const l = this.loading.get(id); if (!l) return false; this.rate.got(l.size - l.got, now); this.rate.end(now); l.got = l.size; l.here = true; this.down = this.wait = 0; return true; }
  /** It can be shown. `bytes` is what it takes in memory, and what else is known comes along. */
  ready(id, bytes, more = {}) {
    this.loading.delete(id); const x = this.items.get(id); if (!x) return false;
    this.space(bytes, this.uses().get(id) ?? Infinity);
    Object.assign(x, more); this.have.set(id, { bytes, shown: 0 });
    return true;
  }
  /** `later` means that there is no connection. Otherwise something is wrong with the file, and it isn't tried again for an hour. */
  failed(id, later, now) {
    const l = this.loading.get(id); if (l && !l.here) this.rate.end(now); this.loading.delete(id); this.have.delete(id);
    if (later) { this.wait = Math.min(60000, this.wait * 2 || 3000); this.down = now + this.wait; return; }
    this.bad.set(id, { until: now + HOUR });
    this.coming = this.coming.map((s) => (s.ids.includes(id) ? { ...s, ids: s.ids.filter((x) => x !== id) } : s)).filter((s) => s.ids.length);
  }

  // ---- showing ----------------------------------------------------------------------------------------------------------------

  /** If nothing can come any more. */
  get over() { return this.dry && !this.coming.length && !this.loading.size; }
  /**
   * The next one that is ready. What isn't ready stays in front and has its turn as soon as it is. `late` is for how long the
   * one on the screen should be gone already. If that gets long, something from before comes back.
   */
  take(now, late = 0) {
    this.fill(now);
    // Videos that aren't there yet are passed over, but only a few pictures, as one further on may still be here from the last round.
    let i = -1; for (let k = 0, n = 0; k < this.coming.length && n < 6; k++) { const { ids } = this.coming[k]; if (ids.every((id) => this.have.has(id))) { i = k; break; } if (!heavy(this.items.get(ids[0]) || {})) n++; }
    // A picture that is on its way in the middle of an order is worth a moment.
    const x = this.items.get(this.coming[0]?.ids[0]);
    if (i > 0 && !this.mixed && late < 1500 && x && !heavy(x) && this.coming[0].ids.some((id) => this.loading.has(id))) return null;
    if (i >= 0) { const [s] = this.coming.splice(i, 1); return this.show(s); }
    const film = this.now && this.items.get(this.now.ids[0])?.video;
    if (now >= this.down && late < (film ? 2000 : Math.max(10000, 1000 * (this.set.secs || 7)))) return null;
    const old = [...this.have].filter(([id, h]) => h.shown && !this.now?.ids.includes(id)).sort((a, b) => a[1].shown - b[1].shown)[0];
    return old ? this.show({ ids: [old[0]], round: this.shownRound, spare: true }) : null;
  }
  show(s) {
    if (this.now) { this.past.push(this.now); if (this.past.length > 100) this.past.shift(); }
    this.now = s; this.turns++;
    if (s.round > this.shownRound) { this.shownRound = s.round; this.seen.clear(); }
    if (!s.spare) for (const id of s.ids) this.seen.add(id);
    if (!this.mixed && !s.fresh && !s.spare && !s.old) this.mark = this.items.get(s.ids.at(-1)) || this.mark;
    for (const id of s.ids) { const h = this.have.get(id); if (h) h.shown = this.turns; }
    this.tidy();
    return s;
  }
  /** What was there stays only in a third of the room, for when it comes back or the connection goes away. */
  tidy() {
    const uses = this.uses(), old = this.rest(uses).filter(([id, h]) => h.shown && !(uses.get(id) < AHEAD)); let sum = old.reduce((n, [, h]) => n + h.bytes, 0);
    for (const [id, h] of old) { if (sum <= this.limit / 3) break; this.have.delete(id); sum -= h.bytes; }
  }
  /** Puts the one from before in front, and what is on the screen after it. */
  back() {
    const s = this.past.pop(); if (!s) return false;
    if (this.now) this.coming.unshift({ ...this.now, old: true });
    this.now = null; this.coming.unshift({ ...s, old: true, spare: false });
    return true;
  }
}

// ---- when to stop, and trips ----------------------------------------------------------------------------------------------

/** When a slide show that begins at `from` ends, in milliseconds, if it ends at `23:00`. It is the next time the clock says so. */
function until(clock, from = Date.now()) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clock || ''); if (!m) return null;
  const d = new Date(from), at = (n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, +m[1], +m[2]).getTime();
  return at(0) > from ? at(0) : at(1);
}
/**
 * The newest trips: some days one after the other, far from where most pictures are, as [{ from, to, items, lat, lon }]. Pictures without
 * a place that were taken in between belong to them.
 */
function trips(items, { most = 6, far = 80, few = 8 } = {}) {
  const placed = items.filter((i) => i.lat !== null && i.lat !== undefined && i.lon !== null && i.lon !== undefined && !i.hide).sort((a, b) => a.t - b.t);
  if (placed.length < 2 * few) return [];
  // Home is where there are pictures from the most days.
  const at = new Map(); for (const i of placed) { const k = `${Math.round(i.lat * 2)} ${Math.round(i.lon * 2)}`, c = at.get(k) || { days: new Set(), lat: 0, lon: 0, n: 0 }; c.days.add(Math.floor(i.t / DAY)); c.lat += i.lat; c.lon += i.lon; c.n++; at.set(k, c); }
  const home = [...at.values()].sort((a, b) => b.days.size - a.days.size || b.n - a.n)[0], [hy, hx] = [home.lat / home.n, home.lon / home.n], out = [];
  let now = null;
  for (const i of placed) {
    if (P.finding.apart(hy, hx, i.lat, i.lon) < far) { now = null; continue; }
    if (now && i.t - now.to < 4 * DAY && P.finding.apart(now.lat, now.lon, i.lat, i.lon) < 800) { now.to = i.t; now.placed.push(i); } else out.push((now = { from: i.t, to: i.t, lat: i.lat, lon: i.lon, placed: [i] }));
  }
  return out.filter((x) => x.placed.length >= few && x.to - x.from > DAY / 2).slice(-most).reverse().map(({ from, to, placed: p }) => { const m = p[Math.floor(p.length / 2)]; return { from, to, lat: m.lat, lon: m.lon, items: items.filter((i) => i.t >= from && i.t <= to && !i.hide) }; });
}

P.plan = { Plan, Rate, fit, room, largest, until, trips, LARGE };
})();
