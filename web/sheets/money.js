// Loans, savings, bonds and what things are worth over time. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./science.js') : globalThis.Sheets;
const { E, Arr, def, alias, isErr, toNum, need, toArr, day, lastOf, yearPart, days360, fromSerial, toSerial, numbersIn, deref } = Sheets;

// Money you get is positive and money you pay is negative, as in Excel. `t` is 1 if payments come at the start of each period.

const fv = (r, n, p, v = 0, t = 0) => { if (r === 0) return -(v + p * n); const g = (1 + r) ** n; return -(v * g + p * (1 + r * (t ? 1 : 0)) * (g - 1) / r); };
const pmt = (r, n, v, f = 0, t = 0) => { if (n === 0) throw E.NUM; if (r === 0) return -(v + f) / n; const g = (1 + r) ** n; return -(v * g + f) * r / ((1 + r * (t ? 1 : 0)) * (g - 1)); };
const ipmt = (r, k, n, v, f = 0, t = 0) => { need(k >= 1 && k < n + 1); const p = pmt(r, n, v, f, t); if (t && k === 1) return 0; const x = fv(r, k - 1, p, v, t) * r; return t ? x / (1 + r) : x; };
def('PMT', 'nnn/nn', 'rate, periods, amount, [left at the end], [1 at the start]', 'The payment for a loan each period.', pmt); def('FV', 'nnn/nn', 'rate, periods, payment, [amount now], [1 at the start]', 'What savings or a loan come to at the end.', fv);
def('PV', 'nnn/nn', 'rate, periods, payment, [left at the end], [1 at the start]', 'What payments to come are worth now.', (r, n, p, f = 0, t = 0) => { if (r === 0) return -(f + p * n); const g = (1 + r) ** n; return -(f + p * (1 + r * (t ? 1 : 0)) * (g - 1) / r) / g; });
def('NPER', 'nnn/nn', 'rate, payment, amount, [left at the end], [1 at the start]', 'How many payments it takes.', (r, p, v, f = 0, t = 0) => { if (r === 0) return p === 0 ? E.NUM : -(v + f) / p; const k = p * (1 + r * (t ? 1 : 0)), x = (k - f * r) / (k + v * r); return x <= 0 ? E.NUM : Math.log(x) / Math.log(1 + r); });
def('IPMT', 'nnnn/nn', 'rate, which period, periods, amount, [left at the end], [1 at the start]', 'The interest in one payment.', ipmt); def('PPMT', 'nnnn/nn', 'rate, which period, periods, amount, [left at the end], [1 at the start]', 'What one payment takes off the loan.', (r, k, n, v, f = 0, t = 0) => pmt(r, n, v, f, t) - ipmt(r, k, n, v, f, t));
const part = (f) => (r, n, v, a, b, t) => { need(r > 0 && n > 0 && v > 0 && a >= 1 && b >= a && b <= n && b - a < 1e5 && (t === 0 || t === 1)); let s = 0; for (let k = Math.ceil(a); k <= b; k++) s += f(r, k, n, v, 0, t); return s; };
def('CUMIPMT', 'nnnnni', 'rate, periods, amount, first, last, 1 at the start', 'The interest in several payments.', part(ipmt)); def('CUMPRINC', 'nnnnni', 'rate, periods, amount, first, last, 1 at the start', 'What several payments take off the loan.', part((r, k, n, v, f, t) => pmt(r, n, v, f, t) - ipmt(r, k, n, v, f, t)));
def('ISPMT', 'nnnn', 'rate, which period, periods, amount', 'The interest if the loan goes down by the same amount each time.', (r, k, n, v) => (n === 0 ? E.DIV : v * r * (k / n - 1)));

/** Where `f` is zero, starting from a guess. First by its slope, and if that runs away by halving. */
function zero(f, guess, low = -0.999999999) {
  let x = guess;
  for (let i = 0; i < 60; i++) {
    const y = f(x), h = Math.max(1e-7, Math.abs(x) * 1e-7), d = (f(x + h) - f(x - h)) / (2 * h), z = x - y / d;
    if (!isFinite(z) || z <= low) break;
    if (Math.abs(z - x) < 1e-13 * Math.max(1, Math.abs(z))) return z;
    x = z;
  }
  const at = [-0.99, -0.9, -0.7, -0.5, -0.3, -0.1, -0.01, 0, 0.01, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 100, 1000, 1e5].sort((a, b) => Math.abs(a - guess) - Math.abs(b - guess));
  const sorted = [...at].sort((a, b) => a - b), spans = sorted.slice(1).map((b, i) => [sorted[i], b]).sort((p, q) => Math.abs((p[0] + p[1]) / 2 - guess) - Math.abs((q[0] + q[1]) / 2 - guess));
  for (let [a, b] of spans) {
    let u = f(a), v = f(b);
    if (!isFinite(u) || !isFinite(v) || u * v > 0) continue;
    for (let i = 0; i < 200; i++) { const m = (a + b) / 2, w = f(m); if (m === a || m === b) break; if (u * w <= 0) b = m; else { a = m; u = w; } }
    return (a + b) / 2;
  }
  throw E.NUM;
}
def('RATE', 'nnn/nnn', 'periods, payment, amount, [left at the end], [1 at the start], [guess]', 'The interest of a loan each period.', (n, p, v, f = 0, t = 0, g = 0.1) => { need(n > 0); return zero((r) => (Math.abs(r) < 1e-12 ? v + p * n + f : -fv(r, n, p, v, t) + f), g); });
const flows = (v) => { const l = v.filter((x) => typeof x === 'number'); return l; };
def('NPV', 'n(l)', 'rate, amounts, …', 'What amounts to come are worth now. The first one is a period away.', (r, ...l) => { if (r === -1) return E.DIV; let s = 0, g = 1; for (const x of l.flat()) s += x / (g *= 1 + r); return s; });
def('IRR', 'm/n', 'amounts, [guess]', 'The rate at which amounts come out even.', (m, g = 0.1) => { const bad = m.d.find(isErr); if (bad) return bad; const l = flows(m.d); need(l.some((x) => x > 0) && l.some((x) => x < 0)); return zero((r) => { let s = 0; for (let i = l.length - 1; i >= 0; i--) s = s / (1 + r) + l[i]; return s; }, g); });
def('MIRR', 'mnn', 'amounts, rate you pay, rate you get', 'IRR with different rates for borrowing and saving.', (m, a, b) => { const l = flows(m.d), n = l.length; if (!l.some((x) => x > 0) || !l.some((x) => x < 0)) return E.DIV; let p = 0, q = 0; l.forEach((x, i) => { if (x >= 0) p += x * (1 + b) ** (n - 1 - i); else q += x / (1 + a) ** i; }); return (p / -q) ** (1 / (n - 1)) - 1; });
const dated = (m, t) => { const v = m.d.map((x) => { x = toNum(x); if (isErr(x)) throw x; return x; }), d = t.d.map((x) => { x = toNum(x); if (isErr(x)) throw x; return day(x); }); need(v.length === d.length && d.every((x) => x >= d[0])); return [v, d]; };
def('XNPV', 'nmm', 'rate, amounts, dates', 'What amounts on some dates are worth on the first one.', (r, m, t) => { need(r > -1); const [v, d] = dated(m, t); return v.reduce((s, x, i) => s + x / (1 + r) ** ((d[i] - d[0]) / 365), 0); });
def('XIRR', 'mm/n', 'amounts, dates, [guess]', 'The yearly rate at which amounts on some dates come out even.', (m, t, g = 0.1) => { need(g > -1); const [v, d] = dated(m, t); need(v.some((x) => x > 0) && v.some((x) => x < 0)); return zero((r) => v.reduce((s, x, i) => s + x / (1 + r) ** ((d[i] - d[0]) / 365), 0), g); });
def('EFFECT', 'ni', 'rate, times a year', 'The yearly rate with interest on interest.', (r, n) => (r <= 0 || n < 1 ? E.NUM : (1 + r / n) ** n - 1)); def('NOMINAL', 'ni', 'rate, times a year', 'The yearly rate without interest on interest.', (r, n) => (r <= 0 || n < 1 ? E.NUM : ((1 + r) ** (1 / n) - 1) * n));
def('RRI', 'nnn', 'periods, start, end', 'The rate at which something grows from start to end.', (n, a, b) => (n <= 0 || a === 0 ? E.NUM : (b / a) ** (1 / n) - 1)); def('PDURATION', 'nnn', 'rate, start, end', 'How long something takes to grow to the end.', (r, a, b) => (r <= 0 || a <= 0 || b <= 0 ? E.NUM : (Math.log(b) - Math.log(a)) / Math.log(1 + r)));
def('FVSCHEDULE', 'nl', 'amount, rates', 'What an amount comes to with a different rate each time.', (v, l) => l.reduce((x, r) => x * (1 + r), v));
def('DOLLARDE', 'ni', 'price, lower part', 'From a price such as 1.02, meaning 1 and 2/16, to a plain number.', (x, n) => { if (n < 0) return E.NUM; if (n === 0) return E.DIV; const w = Math.trunc(x); return w + (x - w) * 10 ** Math.ceil(Math.log10(n)) / n; }); def('DOLLARFR', 'ni', 'price, lower part', 'The way back from DOLLARDE.', (x, n) => { if (n < 0) return E.NUM; if (n === 0) return E.DIV; const w = Math.trunc(x); return w + (x - w) * n / 10 ** Math.ceil(Math.log10(n)); });

// ---- things that lose their worth ---------------------------------------------------------------------------------------------

def('SLN', 'nnn', 'cost, worth at the end, periods', 'The same loss of worth each period.', (c, s, n) => (n === 0 ? E.DIV : (c - s) / n)); def('SYD', 'nnnn', 'cost, worth at the end, periods, which one', 'A loss of worth that goes down evenly.', (c, s, n, k) => (n <= 0 || k < 1 || k > n ? E.NUM : (c - s) * (n - k + 1) * 2 / (n * (n + 1))));
def('DB', 'nnnn/i', 'cost, worth at the end, periods, which one, [months in the first year]', 'A loss of worth by the same part each period.', (c, s, n, k, m = 12) => { need(c >= 0 && s >= 0 && n > 0 && k >= 1 && k <= n + (m < 12 ? 1 : 0) && m >= 1 && m <= 12); if (c === 0) return 0; const r = Sheets.round(1 - (s / c) ** (1 / n), 3); let sum = 0, x = 0; for (let i = 1; i <= k; i++) { x = i === 1 ? c * r * m / 12 : i > n ? (c - sum) * r * (12 - m) / 12 : (c - sum) * r; sum += x; } return x; });
const ddb = (c, s, n, k, f = 2) => { let x = 0, v = c; for (let i = 1; i <= k; i++) { x = Math.min(v * f / n, Math.max(0, v - s)); v -= x; } return x; };
def('DDB', 'nnnn/n', 'cost, worth at the end, periods, which one, [factor]', 'A loss of worth that is twice as fast at first.', (c, s, n, k, f = 2) => { need(c >= 0 && s >= 0 && n > 0 && k > 0 && k <= n && f > 0 && n < 1e6); if (f >= n) f = n; const r = f / n, was = c * (1 - r) ** (k - 1), is = c * (1 - r) ** k; return Math.max(0, Math.min(was - Math.max(is, s), was - s)); });
def('VDB', 'nnnnn/nb', 'cost, worth at the end, periods, from, to, [factor], [never switch]', 'A loss of worth between two points in time.', (c, s, n, a, b, f = 2, never = false) => {
  need(c >= 0 && s >= 0 && n > 0 && a >= 0 && b >= a && b <= n && f > 0 && n < 1e6);
  let v = c, sum = 0, line = false, each = 0;
  for (let i = 0; i < Math.ceil(b); i++) {
    let x = Math.min(v * Math.min(1, f / n), Math.max(0, v - s));
    if (!never) { const l = Math.max(0, v - s) / (n - i); if (line || l > x) { if (!line) { line = true; each = l; } x = Math.min(each, Math.max(0, v - s)); } }
    const lo = Math.max(a, i), hi = Math.min(b, i + 1); if (hi > lo) sum += x * (hi - lo);
    v -= x;
  }
  return sum;
});
const amor = (list) => (c, d1, d2, s, k, r, b = 0) => { need(c > 0 && s >= 0 && k >= 0 && r > 0 && b !== 2); const f = yearPart(d1, d2, b); return list(c, f, s, k, r); };
def('AMORLINC', 'nnnnin/i', 'cost, bought, end of the first period, worth at the end, period, rate, [way of counting]', 'The French way of losing worth evenly.', amor((c, f, s, k, r) => { const one = c * r, first = f * r * c, all = c - s, n = Math.trunc((all - first) / one); return k === 0 ? Math.min(first, all) : k <= n ? one : k === n + 1 ? all - one * n - first : 0; }));
def('AMORDEGRC', 'nnnnin/i', 'cost, bought, end of the first period, worth at the end, period, rate, [way of counting]', 'The French way of losing worth faster at first.', amor((c, f, s, k, r) => { const life = 1 / r, q = life < 3 ? 1 : life < 5 ? 1.5 : life <= 6 ? 2 : 2.5, rate = r * q, rnd = (x) => Math.round(x); let x = rnd(f * rate * c), v = c - x, rest = v - s; for (let i = 0; i < k; i++) { x = rnd(rate * v); rest -= x; if (rest < 0) { return k - i <= 1 ? rnd(v * 0.5) : 0; } v -= x; } return x; }));

// ---- bonds --------------------------------------------------------------------------------------------------------------------------

const freq = (f) => need(f === 1 || f === 2 || f === 4), basis = (b) => need(b >= 0 && b <= 4);
const back = (m, k) => { const d = fromSerial(m), t = d.y * 12 + d.m - k, y = Math.floor(t / 12), mo = t - y * 12, end = d.d === lastOf(d.y, d.m); return toSerial(y, mo, end ? lastOf(y, mo) : Math.min(d.d, lastOf(y, mo))); };
/** The coupon dates around the day something is bought. */
function coupons(s, m, f, b) {
  s = day(s); m = day(m); need(s < m); freq(f); basis(b);
  const step = 12 / f; let n = 0;
  const guess = Math.max(0, Math.floor((m - s) / 365.25 * f) - 2); n = guess;
  while (back(m, (n + 1) * step) > s) n++;
  const next = back(m, n * step), last = back(m, (n + 1) * step);
  const days = b === 1 ? next - last : b === 3 ? 365 / f : 360 / f;
  const a = b === 0 ? days360(last, s, false) : b === 4 ? days360(last, s, true) : s - last;
  return { next, last, n: n + 1, days, a, left: b === 0 || b === 4 ? days - a : next - s };
}
const cp = (name, what, f) => def(name, 'nni/i', 'bought, due, coupons a year, [way of counting]', what, (s, m, k, b = 0) => f(coupons(s, m, k, b)));
cp('COUPNUM', 'How many coupons are left.', (c) => c.n); cp('COUPPCD', 'The coupon date before.', (c) => c.last); cp('COUPNCD', 'The next coupon date.', (c) => c.next); cp('COUPDAYBS', 'Days since the last coupon.', (c) => c.a); cp('COUPDAYS', 'Days between coupons.', (c) => c.days); cp('COUPDAYSNC', 'Days until the next coupon.', (c) => c.left);
function price(s, m, r, y, red, f, b) {
  const c = coupons(s, m, f, b), k = 100 * r / f, w = c.left / c.days, acc = k * c.a / c.days;
  if (c.n === 1) return (red + k) / (1 + w * y / f) - acc;
  let p = red / (1 + y / f) ** (c.n - 1 + w); for (let i = 0; i < c.n; i++) p += k / (1 + y / f) ** (i + w);
  return p - acc;
}
def('PRICE', 'nnnnni/i', 'bought, due, rate, yield, paid back, coupons a year, [way of counting]', 'The price of a bond.', (s, m, r, y, red, f, b = 0) => { need(r >= 0 && y >= 0 && red > 0); return price(s, m, r, y, red, f, b); });
def('YIELD', 'nnnnni/i', 'bought, due, rate, price, paid back, coupons a year, [way of counting]', 'The yield of a bond.', (s, m, r, p, red, f, b = 0) => { need(r >= 0 && p > 0 && red > 0); return zero((y) => price(s, m, r, y, red, f, b) - p, 0.05, -f); });
function duration(s, m, r, y, f, b) { need(r >= 0 && y >= 0); const c = coupons(s, m, f, b), w = c.left / c.days, k = 100 * r / f; let p = 0, t = 0; for (let i = 0; i < c.n; i++) { const v = (k + (i === c.n - 1 ? 100 : 0)) / (1 + y / f) ** (i + w); p += v; t += v * (i + w); } return t / p / f; }
def('DURATION', 'nnnni/i', 'bought, due, rate, yield, coupons a year, [way of counting]', 'How long the money of a bond is out, on average.', (s, m, r, y, f, b = 0) => duration(s, m, r, y, f, b)); def('MDURATION', 'nnnni/i', 'bought, due, rate, yield, coupons a year, [way of counting]', 'How much the price of a bond moves with its yield.', (s, m, r, y, f, b = 0) => duration(s, m, r, y, f, b) / (1 + y / f));
const span = (s, m, b) => { basis(b); s = day(s); m = day(m); need(s < m); return yearPart(s, m, b); };
def('DISC', 'nnnn/i', 'bought, due, price, paid back, [way of counting]', 'The discount rate.', (s, m, p, r, b = 0) => { need(p > 0 && r > 0); return (r - p) / r / span(s, m, b); }); def('INTRATE', 'nnnn/i', 'bought, due, invested, paid back, [way of counting]', 'The interest rate.', (s, m, p, r, b = 0) => { need(p > 0 && r > 0); return (r - p) / p / span(s, m, b); });
def('RECEIVED', 'nnnn/i', 'bought, due, invested, discount, [way of counting]', 'What is paid back at the end.', (s, m, p, d, b = 0) => { need(p > 0 && d > 0); const x = 1 - d * span(s, m, b); return x <= 0 ? E.NUM : p / x; }); def('PRICEDISC', 'nnnn/i', 'bought, due, discount, paid back, [way of counting]', 'The price with a discount.', (s, m, d, r, b = 0) => { need(d > 0 && r > 0); return r - d * r * span(s, m, b); }); def('YIELDDISC', 'nnnn/i', 'bought, due, price, paid back, [way of counting]', 'The yield with a discount.', (s, m, p, r, b = 0) => { need(p > 0 && r > 0); return (r / p - 1) / span(s, m, b); });
def('PRICEMAT', 'nnnnn/i', 'bought, due, issued, rate, yield, [way of counting]', 'The price if the interest comes at the end.', (s, m, i, r, y, b = 0) => { need(r >= 0 && y >= 0); const im = yearPart(i, m, b), sm = span(s, m, b), is = yearPart(i, s, b); return (100 + im * r * 100) / (1 + sm * y) - is * r * 100; }); def('YIELDMAT', 'nnnnn/i', 'bought, due, issued, rate, price, [way of counting]', 'The yield if the interest comes at the end.', (s, m, i, r, p, b = 0) => { need(r >= 0 && p > 0); const im = yearPart(i, m, b), sm = span(s, m, b), is = yearPart(i, s, b); return ((1 + im * r) / (p / 100 + is * r) - 1) / sm; });
def('ACCRINTM', 'nnnn/i', 'issued, due, rate, amount, [way of counting]', 'Interest that comes at the end.', (i, m, r, v, b = 0) => { need(r > 0 && v > 0); return v * r * span(i, m, b); });
def('ACCRINT', 'nnnnni/ib', 'issued, first interest, bought, rate, amount, coupons a year, [way of counting], [from the start]', 'Interest that has come together.', (i, first, s, r, v, f, b = 0) => { need(r > 0 && v > 0); freq(f); basis(b); i = day(i); s = day(s); need(i < s); return v * r * yearPart(i, s, b); });
const bill = (s, m) => { s = day(s); m = day(m); need(s < m && m - s <= 366); return m - s; };
def('TBILLPRICE', 'nnn', 'bought, due, discount', 'The price of a treasury bill.', (s, m, d) => { need(d > 0); const p = 100 * (1 - d * bill(s, m) / 360); return p < 0 ? E.NUM : p; }); def('TBILLYIELD', 'nnn', 'bought, due, price', 'The yield of a treasury bill.', (s, m, p) => { need(p > 0); return (100 - p) / p * 360 / bill(s, m); });
def('TBILLEQ', 'nnn', 'bought, due, discount', 'The yield of a treasury bill, as for a bond.', (s, m, d) => { need(d > 0); const n = bill(s, m); if (n <= 182) return 365 * d / (360 - d * n); const p = (100 - d * 100 * n / 360) / 100, y = n === 366 ? 366 : 365, t = n / y; return (-2 * t + 2 * Math.sqrt(t * t - (2 * t - 1) * (1 - 1 / p))) / (2 * t - 1); });

if (typeof module !== 'undefined') module.exports = Sheets;
})();
