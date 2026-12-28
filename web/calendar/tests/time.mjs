// Zones against Python's own list of them, and repeating against dateutil, which is written by others. TZ data of both has to be of the same age.
import { spawnSync } from 'node:child_process';
import { C, check, same, done, dice } from './base.mjs';

const py = (code, input) => { const r = spawnSync('python3', ['-I', '-c', code], { input: JSON.stringify(input), maxBuffer: 1 << 28, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); return JSON.parse(r.stdout); };
const r = dice(5);

// Days
for (let i = 0; i < 20000; i++) { const d = r.to(3000000) - 700000, [y, m, n] = C.dateOf(d); if (y < 100) continue; const x = new Date(d * 864e5); check('day', y === x.getUTCFullYear() && m === x.getUTCMonth() + 1 && n === x.getUTCDate() && C.dayOf(y, m, n) === d && C.weekday(d) === x.getUTCDay(), d); if (y > 0 && y < 9999) check('text', C.readDay(C.dayText(d)) === d); }
same('no such day', ['2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '26-01-01', '0000-01-01'].map(C.readDay), [null, null, null, null, null, null]);
same('week numbers', ['2026-12-28', '2027-01-03', '2027-01-04', '2021-01-01'].map((d) => C.weekNumber(C.readDay(d), 1)), [53, 53, 1, 53]);
same('american weeks', ['2026-12-26', '2026-12-27', '2027-01-03'].map((d) => C.weekNumber(C.readDay(d), 0)), [52, 1, 2]);

// All zones, from 1970 to 2037, around each change and at random
// Countries change their minds, and the two lists are of different age. So what is long ago or still to come is only compared where nobody changes anything.
const unsure = (z, u) => !/Berlin|New_York|Sydney|Lord_Howe|Dublin|Troll|Kolkata/.test(z) && (u > C.dayOf(2025, 1, 1) * 1440 || u < C.dayOf(1985, 1, 1) * 1440);
const zones = Intl.supportedValuesOf('timeZone'), asked = [];
let t0 = performance.now();
for (const z of zones) for (let i = 0; i < 30; i++) { const y = 1971 + r.to(66), utc = C.dayOf(y, 1, 1) * 1440 + r.to(525600); if (!unsure(z, utc)) asked.push([z, utc]); }
for (const z of ['Europe/Berlin', 'America/New_York', 'Australia/Lord_Howe', 'Africa/Casablanca', 'Asia/Tehran', 'America/St_Johns', 'Pacific/Apia', 'Asia/Gaza', 'Africa/Cairo', 'Europe/Dublin', 'Antarctica/Troll', 'America/Sao_Paulo'])
  for (const [utc] of C.changesBetween(z, C.dayOf(1971, 1, 1) * 1440, C.dayOf(2037, 1, 1) * 1440)) for (const d of [-61, -31, -1, 0, 1, 29, 60, 61]) if (!unsure(z, utc)) asked.push([z, utc + d]);
const got = asked.map(([z, u]) => C.ahead(z, u));
console.log(`     ${asked.length} moments in ${zones.length} zones, ${Math.round(performance.now() - t0)} ms`);
const want = py(`
import json,sys,zoneinfo,datetime
q=json.load(sys.stdin);U=datetime.timezone.utc;E=datetime.datetime(1970,1,1,tzinfo=U)
def f(z,u):
    try: Z=zoneinfo.ZoneInfo(z)
    except Exception: return None
    return round((E+datetime.timedelta(minutes=u)).astimezone(Z).utcoffset().total_seconds()/60)
print(json.dumps([f(z,u) for z,u in q]))`, asked);
let off = 0; const wrong = new Set();
asked.forEach(([z, u], i) => { if (want[i] !== null && want[i] !== got[i]) { off++; wrong.add(`${z} ${C.wallText(u)} ${got[i]} ${want[i]}`); } });
check('zones like Python', off === 0, [off, ...[...wrong].slice(0, 12)]);

// From the wall to the moment, also in hours that aren't there or come twice. Python calls the second one fold=1.
const walls = [];
for (const z of ['Europe/Berlin', 'America/New_York', 'Australia/Lord_Howe', 'Africa/Casablanca', 'America/St_Johns', 'Europe/Dublin', 'Antarctica/Troll', 'Asia/Kolkata', 'Pacific/Apia', 'America/Havana'])
  for (const [utc, a, b] of C.changesBetween(z, C.dayOf(1995, 1, 1) * 1440, C.dayOf(2036, 1, 1) * 1440)) if (!unsure(z, utc)) for (const d of [-90, -60, -30, -1, 0, 1, 15, 29, 30, 45, 59, 60, 61, 119, 120, 150]) walls.push([z, utc + Math.min(a, b) + d, 0], [z, utc + Math.min(a, b) + d, 1]);
const back = py(`
import json,sys,zoneinfo,datetime
q=json.load(sys.stdin);U=datetime.timezone.utc;E=datetime.datetime(1970,1,1);EU=datetime.datetime(1970,1,1,tzinfo=U)
def f(z,w,late):
    d=(E+datetime.timedelta(minutes=w)).replace(tzinfo=zoneinfo.ZoneInfo(z))
    real=lambda d:(d.astimezone(U)-EU).total_seconds()/60
    a,b=real(d),real(d.replace(fold=1))
    ok=d.astimezone(U).astimezone(zoneinfo.ZoneInfo(z)).replace(tzinfo=None)==d.replace(tzinfo=None)
    return round(b if late and ok else a)
print(json.dumps([f(*x) for x in q]))`, walls);
walls.forEach(([z, w, late], i) => check('wall to moment', C.toUtc(z, w, !!late) === back[i], [z, C.wallText(w), late, C.toUtc(z, w, !!late), back[i]]));
for (const [z, w] of walls) for (const late of [false, true]) { const u = C.toUtc(z, w, late); check('and back', C.toUtc(z, C.toWall(z, u), C.isLate(z, u)) === u, [z, C.wallText(w), late]); }

// Repeating
const rules = [];
const pick = (l, n) => { const c = [...l], out = []; while (out.length < n && c.length) out.push(c.splice(r.to(c.length), 1)[0]); return out; };
for (let i = 0; i < 4000; i++) {
  const f = r.of(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']), p = [`FREQ=${f}`], start = (C.dayOf(2020 + r.to(8), 1, 1) + r.to(365)) * 1440 + r.to(1440);
  if (r() < 0.5) p.push(`INTERVAL=${1 + r.to(4)}`);
  const days = () => pick(C.WD, 1 + r.to(3)), signed = (n) => (r() < 0.3 ? -1 : 1) * (1 + r.to(n));
  if (f === 'DAILY') { if (r() < 0.3) p.push(`BYDAY=${days()}`); if (r() < 0.2) p.push(`BYMONTH=${pick([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 3)}`); if (r() < 0.2) p.push(`BYMONTHDAY=${[signed(28), signed(28)]}`); }
  if (f === 'WEEKLY') { if (r() < 0.8) p.push(`BYDAY=${days()}`); if (r() < 0.3) p.push(`WKST=${r.of(['SU', 'MO', 'SA'])}`); if (r() < 0.15) p.push('BYMONTH=3,10'); }
  if (f === 'MONTHLY') { const k = r(); if (k < 0.3) p.push(`BYMONTHDAY=${[signed(31), signed(31)]}`); else if (k < 0.6) p.push(`BYDAY=${days().map((d) => signed(5) + d)}`); else if (k < 0.8) p.push(`BYDAY=${days()}`, `BYSETPOS=${signed(3)}`); else if (k < 0.9) p.push('BYDAY=FR', 'BYMONTHDAY=13'); }
  if (f === 'YEARLY') { const k = r(); if (k < 0.2) p.push(`BYMONTH=${pick([1, 2, 6, 11], 2)}`, `BYDAY=${days().map((d) => signed(5) + d)}`); else if (k < 0.3) p.push(`BYYEARDAY=${[signed(366), signed(100)]}`); else if (k < 0.4) p.push(`BYWEEKNO=${signed(52)}`, `BYDAY=${days()}`); else if (k < 0.5) p.push(`BYDAY=${signed(20)}${r.of(C.WD)}`); else if (k < 0.6) p.push(`BYMONTH=${1 + r.to(12)}`, `BYMONTHDAY=${signed(31)}`); else if (k < 0.7) p.push('BYMONTHDAY=29,-1'); else if (k < 0.8) p.push('BYMONTH=11', 'BYDAY=TU', 'BYMONTHDAY=2,3,4,5,6,7,8'); }
  if (r() < 0.08) p.push('BYHOUR=8,14', 'BYMINUTE=0,30');
  const e = r(); if (e < 0.3) p.push(`COUNT=${1 + r.to(30)}`); else if (e < 0.6) { const [y, m, d] = C.dateOf(Math.floor(start / 1440) + r.to(1500)); p.push(`UNTIL=${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`); }
  const from = Math.floor(start / 1440) + r.to(1500) - 200;
  rules.push([p.join(';'), start, from, from + 20 + r.to(500)]);
}
t0 = performance.now();
const mine = rules.map(([t, s, a, b]) => C.repeatTimes(t, s, a, b));
console.log(`     ${rules.length} rules, ${Math.round(performance.now() - t0)} ms`);
// dateutil leaves the first one out if the rule doesn't have it, and doesn't count it. We always have it.
const theirs = py(`
import json,sys,datetime
from dateutil.rrule import rrulestr
E=datetime.datetime(1970,1,1);out=[]
for t,s,a,b in json.load(sys.stdin):
    if 'UNTIL=' in t: t+='T235959'
    d=E+datetime.timedelta(minutes=s); x=rrulestr(t,dtstart=d); hit=next(iter(x),None)==d
    if not hit and x._count is not None: x=x.replace(count=x._count-1) if x._count>1 else []
    lo=E+datetime.timedelta(days=a); hi=E+datetime.timedelta(days=b); l=set() if hit else {s} if lo<=d<hi else set()
    for o in x:
        if o>=hi: break
        if o>=lo: l.add(round((o-E).total_seconds()/60))
    out.append(sorted(l))
print(json.dumps(out))`, rules);
rules.forEach((q, i) => check(`repeats ${q[0]} from ${C.wallText(q[1])} in ${C.dayText(q[2])} to ${C.dayText(q[3])}`, JSON.stringify(mine[i]) === JSON.stringify(theirs[i]), { got: mine[i].slice(0, 5).map((w) => C.wallText(w)), want: theirs[i].slice(0, 5).map((w) => C.wallText(w)), n: [mine[i].length, theirs[i].length] }));
for (const [t] of rules) { const a = C.readRule(t), b = C.writeRule(a); same('written and read', C.steady(C.readRule(b)), C.steady(a)); }
same('hostile rules', ['FREQ=DAILY;INTERVAL=0', 'FREQ=SECONDLY', 'FREQ=DAILY;BYDAY=XX', 'FREQ=DAILY;COUNT=-1', '', 'FREQ=MONTHLY;BYMONTHDAY=99', 'RSCALE=CHINESE;FREQ=YEARLY'].map(C.readRule), Array(7).fill(null));
t0 = performance.now(); C.repeatTimes('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', 0, 20000, 21000); C.repeatTimes('FREQ=DAILY;COUNT=999999999', 0, 20000, 20100); C.repeatTimes('FREQ=YEARLY;INTERVAL=10000;BYMONTH=2;BYMONTHDAY=30', 0, 20000, 20100);
check('no rule takes long', performance.now() - t0 < 400, performance.now() - t0);
const say = (t, d = '2026-12-28T09:00') => C.ruleWords(t, C.readWall(d).wall);
same('in words', ['FREQ=DAILY', 'FREQ=DAILY;INTERVAL=3', 'FREQ=WEEKLY;BYDAY=MO,FR', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'FREQ=MONTHLY', 'FREQ=MONTHLY;BYDAY=4MO', 'FREQ=MONTHLY;BYDAY=-1FR', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'FREQ=YEARLY;COUNT=5', 'FREQ=WEEKLY;UNTIL=20270301', 'FREQ=YEARLY;BYMONTH=11;BYDAY=4TH', 'FREQ=HOURLY'].map((t) => say(t)),
  ['Every day', 'Every 3 days', 'Every week on Monday and Friday', 'Every other week on Monday', 'Every weekday', 'Every month on the 28th', 'Every month on the fourth Monday', 'Every month on the last Friday', 'Every month on the last weekday', 'Every year on 28 December, 5 times', 'Every week on Monday, until 1 March 2027', 'Every year on the fourth Thursday of November', 'In a way that this calendar can’t show']);
same('names of zones', ['W. Europe Standard Time', 'Eastern Standard Time', 'Europe/Berlin', '/mozilla.org/20050126_1/Europe/Berlin', '/freeassociation.sourceforge.net/America/Argentina/Buenos_Aires', 'tzone://Microsoft/Utc', 'UTC', 'Nowhere', 'Pacific Standard Time (Mexico)', '', 'Customized Time Zone', 'India Standard Time'].map(C.findZone), ['Europe/Berlin', 'America/New_York', 'Europe/Berlin', 'Europe/Berlin', 'America/Argentina/Buenos_Aires', 'UTC', 'UTC', null, 'America/Tijuana', null, null, 'Asia/Calcutta']);
for (const [w, z] of Object.entries(C.WINDOWS)) check(`zone of ${w}`, C.isZone(z), z);
same('clock', [C.clock(870, 24), C.clock(870, 12), C.clock(0, 12), C.clock(720, 12, true), C.clocks(540, 630, 12), C.clocks(660, 780, 12)], ['14:30', '2:30 pm', '12:00 am', '12 pm', '9:00 to 10:30 am', '11:00 am to 1:00 pm']);
done('time');
