// What a slide show plans: the order, loading ahead over a slow and a jumpy connection, late videos, memory, and a whole day. node web/photos/tests/plan.mjs
import { P, tests, random } from './load.mjs';
const { Plan, Rate, fit, room, largest, until, trips } = P.plan, t = tests('plan'), HOUR = 3600000, MB = 1e6;
const SET = { secs: 7, order: 'mixed', films: 0, pairs: 1, again: 1 };
const pics = (n, o = () => ({}), from = 0) => Array.from({ length: n }, (_, i) => ({ id: `p${String(from + i).padStart(4, '0')}`, t: 1000 * (from + i), k: 1000 * (from + i), size: 3 * MB, is: `h${from + i}`, video: false, tall: false, ...o(from + i) }));

/**
 * Plays with a made-up connection, where at most two files come at the same time and share `speed(ms)` bytes for each millisecond.
 * Like in Drive, only files of more than four pieces say how far they are.
 */
function play(plan, { speed, hours = 1, step = 100, keeps = (x) => (x.video || x.moves ? x.size : 0.5 * MB), each, off = () => false, start = 0 }) {
  const on = new Map(), log = [], gaps = []; let now = start, end = now, most = 0, sent = 0, waited = 0, since = null;
  const stop = start + hours * HOUR;
  for (; now < stop && !plan.over; now += step) {
    each?.(now, plan);
    const share = speed(now) * step / Math.max(1, on.size);
    for (const [id, l] of on) {
      if (off(now)) { on.delete(id); plan.failed(id, true, now); continue; }
      l.got += share; sent += share; const x = l.x;
      if (l.got >= x.size) { on.delete(id); plan.arrived(id, now); plan.ready(id, keeps(x), {}); } else if (x.size > 4 * MB && Math.floor(l.got / MB) > l.said) { l.said = Math.floor(l.got / MB); plan.progress(id, l.got / x.size, now); }
    }
    if (now >= end) {
      const s = plan.take(now, now - end);
      if (s) { log.push({ ids: s.ids, at: now, spare: !!s.spare, late: now - end, have: s.ids.every((id) => plan.have.has(id)) }); if (now - end > 200) gaps.push(now - end); waited += now - end; end = now + plan.lasts(s); since = null; } else since ??= now;
    }
    if (now % 500 === 0) for (const id of plan.want(now, end)) { plan.begin(id, now); on.set(id, { x: plan.items.get(id), got: 0, said: 0 }); if (on.size > 2) t.check('two at most', false); }
    most = Math.max(most, plan.used);
  }
  return { log, gaps, most, sent, waited, now, end };
}
const flat = (r) => r.log.filter((x) => !x.spare).flatMap((x) => x.ids);

{ // Order.
  const items = pics(100, (i) => ({ tall: i % 3 === 0 })), quick = { speed: () => 1e4, hours: 0.6 };
  for (const order of ['old', 'new']) { const r = play(new Plan({ items, set: { ...SET, order }, rnd: random(1).r }), quick), got = flat(r).slice(0, 100), want = items.map((x) => x.id); t.same(order, got, order === 'old' ? want : want.reverse()); }
  for (let seed = 0; seed < 20; seed++) {
    const r = play(new Plan({ items, set: SET, rnd: random(seed).r }), quick), all = flat(r); t.check('several rounds', all.length > 250, all.length);
    for (let i = 0; i + 100 <= 200; i += 100) t.same('nothing repeats before all were there', new Set(all.slice(i, i + 100)).size, 100);
    t.check('the second round is in another order', all.slice(0, 100).join() !== all.slice(100, 200).join());
    let near = Infinity; const at = new Map(); all.forEach((id, i) => { if (at.has(id)) near = Math.min(near, i - at.get(id)); at.set(id, i); }); t.check('and nothing comes back soon at the seam', near >= 20, near);
    t.check('upright ones are beside each other', r.log.filter((x) => x.ids.length === 2).length > 20 && r.log.every((x) => x.ids.length === 1 || x.ids.every((id) => items.find((y) => y.id === id).tall)));
  }
  const thin = play(new Plan({ items, set: SET, wide: false, rnd: random(3).r }), quick); t.check('on a narrow screen each is alone', thin.log.every((x) => x.ids.length === 1));
  const once = new Plan({ items, set: { ...SET, again: 0 }, rnd: random(3).r }), r1 = play(once, { ...quick, hours: 5 }); t.same('at the end it stops, and all were there once', [flat(r1).length, new Set(flat(r1)).size, once.over], [100, 100, true]);
  const from = play(new Plan({ items, set: { ...SET, order: 'old', pairs: 0, again: 0 }, first: 'p0040' }), quick); t.same('from one picture on', [flat(from)[0], flat(from)[1], flat(from).length], ['p0040', 'p0041', 60]);
  const mixed = play(new Plan({ items, set: { ...SET, again: 0 }, first: 'p0041', rnd: random(5).r }), quick); t.same('and shuffled it comes first, and once', [flat(mixed)[0], new Set(flat(mixed)).size, flat(mixed).length], ['p0041', 100, 100]);
  for (const n of [1, 2, 3]) { const r = play(new Plan({ items: pics(n), set: SET, rnd: random(n).r }), quick); t.check(`${n} go round too`, flat(r).length > 100); if (n > 2) t.check('without the same one twice in a row', flat(r).every((x, i, l) => !i || l[i - 1] !== x)); }
  t.same('nothing at all is over at once', play(new Plan({ items: [], set: SET }), quick).log.length, 0);
}
{ // Videos over a slow connection, 600 kB a second. Pictures of 1.5 MB, and one in ten is a video of 5 to 60 MB.
  const r0 = random(9), items = pics(200, (i) => (i % 10 === 4 ? { video: true, size: r0.int(55) * MB + 5 * MB, long: 10 + r0.int(40) } : { size: 1.5 * MB })), plan = new Plan({ items, set: SET, rnd: random(2).r }), r = play(plan, { speed: () => 600, hours: 1 });
  const films = r.log.filter((x) => plan.items.get(x.ids[0]).video).length; t.check('films are shown', films >= 15, films); t.check('nothing waits after the start', r.gaps.filter((g) => g > 1500).length <= 1, r.log.filter((x) => x.late > 200)); t.check('memory', r.most <= 300 * MB, r.most); t.check('no spare ones', r.log.every((x) => !x.spare)); t.check('what is shown is there', r.log.every((x) => x.have));
  const early = flat(r).filter((id) => !plan.items.get(id).video).slice(0, 180); t.same('no picture twice in a round', new Set(early).size, 180); t.same('every video had its turn', new Set(flat(r).filter((id) => plan.items.get(id).video)).size, 20); t.say(`600 kB a second: ${r.log.length} shown in an hour, ${films} of them videos, ${r.gaps.length} times something was late, at most ${Math.max(0, ...r.gaps)} ms, memory at most ${Math.round(r.most / MB)} MB`);
}
{ // A jumpy one: 4 MB a second for some seconds, then almost nothing, never the same.
  const j = random(4); let until_ = 0, v = 0; const speed = (now) => { if (now >= until_) { v = j.yes(0.5) ? 4000 : 60; until_ = now + 2000 + j.int(9000); } return v; };
  const r0 = random(11), items = pics(300, (i) => (i % 8 === 3 ? { video: true, size: r0.int(90) * MB + 4 * MB, long: 5 + r0.int(60) } : {})), plan = new Plan({ items, set: SET, rnd: random(8).r }), r = play(plan, { speed, hours: 1 });
  const films = r.log.filter((x) => plan.items.get(x.ids[0]).video).length; t.check('films over a jumpy one', films >= 20, films); t.check('at most a few waits, and short', r.gaps.filter((g) => g > 3000).length <= 2 && r.waited < 40000, r.gaps); t.check('memory over a jumpy one', r.most <= 300 * MB, r.most);
  t.say(`A jumpy connection: ${r.log.length} shown, ${films} videos, ${r.gaps.length} times late, at most ${Math.max(0, ...r.gaps)} ms, memory at most ${Math.round(r.most / MB)} MB`);
}
{ // A video that is late moves back, and pictures go on.
  const items = [{ id: 'film', t: 1, k: 1, size: 100 * MB, video: true, long: 10 }, ...pics(40, () => ({ size: 0.3 * MB }), 5)], plan = new Plan({ items, set: { ...SET, order: 'old', pairs: 0 } }), r = play(plan, { speed: () => 1000, hours: 0.2 }), at = r.log.findIndex((x) => x.ids[0] === 'film');
  t.check('pictures come before a video that isn’t there yet', at > 5 && at < 30, at); t.same('and none is left out', flat(r).slice(0, 41).filter((x) => x !== 'film'), items.slice(1).map((x) => x.id)); t.check('no wait', r.gaps.filter((g) => g > 1000).length <= 1, r.gaps);
  // It isn't fetched long before it is needed.
  const late = [...pics(100, () => ({ size: 0.3 * MB })), { id: 'film', t: 1e9, k: 1e9, size: 20 * MB, video: true, long: 10 }], q = new Plan({ items: late, set: { ...SET, order: 'old', pairs: 0 } }); let begun = null; play(q, { speed: () => 1000, hours: 0.25, each: (now) => { if (q.loading.has('film')) begun ??= now; } });
  t.check('begun in time, and not much earlier', begun > 550000 && begun < 690000, begun); t.say(`A video of 20 MB that is due after 700 s, at 1 MB a second, is begun after ${Math.round(begun / 1000)} s`);
}
{ // Without a connection.
  const items = pics(300), plan = new Plan({ items, set: { ...SET, pairs: 0 }, rnd: random(6).r }), r = play(plan, { speed: () => 2000, hours: 1, off: (now) => now > 0.2 * HOUR && now < 0.6 * HOUR });
  const during = r.log.filter((x) => x.at > 0.21 * HOUR && x.at < 0.6 * HOUR); t.check('it goes on with what it has', during.length > 60 && during.some((x) => x.spare), during.length); t.check('with different ones', new Set(during.flatMap((x) => x.ids)).size > 40, new Set(during.flatMap((x) => x.ids)).size); t.check('and then with new ones', r.log.filter((x) => x.at > 0.62 * HOUR).every((x) => !x.spare));
}
{ // New ones, others that go, and files that can't be read.
  for (const order of ['mixed', 'old', 'new']) {
    const items = pics(60), plan = new Plan({ items, set: { ...SET, order }, rnd: random(7).r }); let done = 0, came = null;
    const r = play(plan, { speed: () => 5000, hours: 0.5, each: (now) => { if (now > 100000 && !done++) { came = now; plan.update([...items.filter((x) => x.id !== 'p0030'), ...pics(3, () => ({}), 900)]); } } }), after = r.log.filter((x) => x.at > came);
    t.check(`${order}: new ones show up soon`, ['p0900', 'p0901', 'p0902'].every((id) => after.slice(0, 9).some((x) => x.ids.includes(id))), after.slice(0, 9)); t.check(`${order}: one that is gone isn’t shown`, after.slice(1).every((x) => !x.ids.includes('p0030')));
    const all = flat(r), first = all.slice(0, 62); t.check(`${order}: and nothing repeats in this round`, new Set(first).size >= 61, new Set(first).size);
  }
  const plan = new Plan({ items: pics(10), set: SET, rnd: random(1).r }); let n = 0; const want = plan.want.bind(plan); plan.want = (now, end) => want(now, end).filter((id) => { if (id === 'p0003' || id === 'p0004') { plan.begin(id, now); plan.failed(id, false, now); n++; return false; } return true; });
  const r = play(plan, { speed: () => 5000, hours: 0.9 }); t.check('damaged ones are left out, and not asked for again and again', r.log.length > 100 && !flat(r).includes('p0003') && n <= 4, n);
  const all = new Plan({ items: pics(5), set: SET }); for (let i = 0; i < 50 && !all.over; i++) for (const id of all.want(i, i)) { all.begin(id, i); all.failed(id, false, i); } t.check('if none can be shown it ends', all.over);
  const set = new Plan({ items: pics(50), set: SET, rnd: random(2).r }); const a = play(set, { speed: () => 9000, hours: 0.03 }), had = flat(a); set.change({ ...SET, order: 'old', pairs: 0 }); const b = play(set, { speed: () => 9000, hours: 0.05, start: a.end }); t.check('another order goes on from there', had.length > 5 && flat(b).length > 5 && flat(b).slice(1, 6).every((x, i, l) => !i || l[i - 1] < x), flat(b).slice(0, 5));
  const bk = new Plan({ items: pics(20), set: { ...SET, order: 'old' } }), c = play(bk, { speed: () => 9000, hours: 0.01 }); const seen = flat(c); bk.back(); const back = bk.take(c.end); const on = bk.take(c.end); t.same('back, and on again', [back.ids[0], on.ids[0]], [seen.at(-2), seen.at(-1)]);
}
{ // A whole day, and a week of small sets. Everything stays bounded.
  const r0 = random(21), items = pics(900, (i) => (i % 12 === 5 ? { video: true, size: r0.int(150) * MB + 5 * MB, long: 5 + r0.int(80) } : i % 50 === 7 ? { moves: true, loop: 1 + r0.int(5), size: 6 * MB } : { tall: r0.yes(0.3), size: (1 + r0.int(6)) * MB }));
  const plan = new Plan({ items, set: { ...SET, secs: 10 }, rnd: random(33).r }), jump = random(5); let v = 3000, next = 0;
  const t0 = performance.now(), r = play(plan, { speed: (now) => { if (now > next) { v = 800 + jump.int(6000); next = now + 3000 + jump.int(20000); } return v; }, hours: 24, step: 250, off: (now) => now > 9 * HOUR && now < 9.1 * HOUR }), all = flat(r);
  const times = new Map(); for (const id of all) times.set(id, (times.get(id) || 0) + 1); const n = [...times.values()];
  t.check('all of them, about as often', times.size === 900 && Math.max(...n) - Math.min(...n) <= 2, [times.size, Math.min(...n), Math.max(...n)]); t.check('memory over a day', r.most <= 300 * MB, r.most); t.check('lists stay short', plan.coming.length <= 240 && plan.past.length <= 100 && plan.recent.length <= 100 && plan.have.size < 700, [plan.coming.length, plan.have.size]); t.check('hardly any wait in a day', r.waited < 240000, r.waited);
  t.say(`A day: ${r.log.length} shown, each ${Math.min(...n)} to ${Math.max(...n)} times, late ${r.gaps.length} times and ${Math.round(r.waited / 1000)} s in all, memory at most ${Math.round(r.most / MB)} MB, ${(r.sent / 1e9).toFixed(1)} GB fetched. ${Math.round(performance.now() - t0)} ms`);
  const small = new Plan({ items: pics(120), set: { ...SET, secs: 10 }, rnd: random(3).r }), s = play(small, { speed: () => 3000, hours: 24, step: 250 }); t.check('a small album is fetched once and not all day', s.sent < 1.05 * 360 * MB, s.sent);
}
{ // The speed, what fits, and when it ends.
  const even = new Rate(), wild = new Rate(); even.begin(0); wild.begin(0); for (let i = 1; i <= 100; i++) { even.got(1e6, i * 1000); wild.got(i % 2 ? 1.95e6 : 0.05e6, i * 1000); } t.check('an even speed is taken as it is', Math.abs(even.speed() - 1000) < 60, even.speed()); t.check('a jumpy one with care', wild.speed() < 400, wild.speed()); t.check('and when nothing comes it falls', even.speed(130000) < 60, even.speed(130000));
  const N = P.NONE, x = [{ id: 'a', size: 10, is: 'x' }, { id: 'b', size: 10, is: 'x' }, { id: 'c', size: 250 * MB, is: 'y', video: true }, { id: 'd', size: 5, is: 'z', fact: { none: N.unknown } }, { id: 'e', size: 5, is: 'q', video: true, fact: { none: N.large } }], ids = (f) => Object.values(f).map((l) => l.map((i) => i.id).join(''));
  t.same('copies once, large and broken ones apart', ids(fit(x)), ['ae', 'c', 'd']); t.same('without videos', ids(fit(x, { films: -1 })), ['a', '', 'd']); t.same('less where there is less', [room(2), room(4), room(8), room()].map((n) => n / MB), [120, 200, 300, 300]); t.check('and the largest', largest(300 * MB) === 200 * MB);
  const at = (...a) => new Date(2026, ...a).getTime(); t.same('later today, or tomorrow', [until('23:30', at(5, 1, 20)), until('02:00', at(5, 1, 20)), until('20:00', at(5, 1, 20)), until('25:00'), until('')], [at(5, 1, 23, 30), at(5, 2, 2), at(5, 2, 20), null, null]); t.same('also at the end of a year', until('01:00', at(11, 31, 20)), new Date(2027, 0, 1, 1).getTime());
  const home = Array.from({ length: 60 }, (_, i) => ({ id: `h${i}`, t: i * 86400 * (i < 17 ? 2.9 : 4), lat: 47.37, lon: 8.54 })), away = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, t: 50 * 86400 + i * 20000, lat: 38.7 + i / 50, lon: -9.4 })), T = trips([...home, ...away, { id: 'in', t: 50 * 86400 + 5, lat: null, lon: null }]);
  t.same('a trip', T.map((x) => [x.items.filter((i) => i.id[0] === 'w').length, x.items.some((i) => i.id === 'in')]), [[12, true]]); t.same('no trips without places', trips(pics(50)).length, 0);
}
t.end();
