// Loans, savings, bonds and what things are worth over time. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./science.js') : globalThis.Sheets;
const { E, Arr, def, alias, isErr, toNum, need, toArr, day, lastOf, yearPart, days360, fromSerial, toSerial, numbersIn, deref } = Sheets;

// Money you get is positive and money you pay is negative, as in Excel. `t` is 1 if payments come at the start of each period.

const fv = (r, n, p, v = 0, t = 0) => { if (r === 0) return -(v + p * n); const g = (1 + r) ** n; return -(v * g + p * (1 + r * (t ? 1 : 0)) * (g - 1) / r); };
const pmt = (r, n, v, f = 0, t = 0) => { if (n === 0) throw E.NUM; if (r === 0) return -(v + f) / n; const g = (1 + r) ** n; return -(v * g + f) * r / ((1 + r * (t ? 1 : 0)) * (g - 1)); };
const ipmt = (r, k, n, v, f = 0, t = 0) => { need(k >= 1 && k < n + 1); const p = pmt(r, n, v, f, t); if (t && k === 1) return 0; const x = fv(r, k - 1, p, v, t) * r; return t ? x / (1 + r) : x; };
def('PMT', 'nnn/nn', 'rate, periods, amount, [future value], [1 at the start]', 'The payment for a loan each period.', pmt); def('FV', 'nnn/nn', 'rate, periods, payment, [present value], [1 at the start]', 'The future value of a loan or savings.', fv);
def('PV', 'nnn/nn', 'rate, periods, payment, [future value], [1 at the start]', 'The present value of a series of payments.', (r, n, p, f = 0, t = 0) => { if (r === 0) return -(f + p * n); const g = (1 + r) ** n; return -(f + p * (1 + r * (t ? 1 : 0)) * (g - 1) / r) / g; });
def('NPER', 'nnn/nn', 'rate, payment, amount, [future value], [1 at the start]', 'The number of payments.', (r, p, v, f = 0, t = 0) => { if (r === 0) return p === 0 ? E.NUM : -(v + f) / p; const k = p * (1 + r * (t ? 1 : 0)), x = (k - f * r) / (k + v * r); return x <= 0 ? E.NUM : Math.log(x) / Math.log(1 + r); });
def('IPMT', 'nnnn/nn', 'rate, period, periods, amount, [future value], [1 at the start]', 'The interest part of a loan payment.', ipmt); def('PPMT', 'nnnn/nn', 'rate, period, periods, amount, [future value], [1 at the start]', 'The principal part of a loan payment.', (r, k, n, v, f = 0, t = 0) => pmt(r, n, v, f, t) - ipmt(r, k, n, v, f, t));
const part = (f) => (r, n, v, a, b, t) => { need(r > 0 && n > 0 && v > 0 && a >= 1 && b >= a && b <= n && b - a < 1e5 && (t === 0 || t === 1)); let s = 0; for (let k = Math.ceil(a); k <= b; k++) s += f(r, k, n, v, 0, t); return s; };
def('CUMIPMT', 'nnnnni', 'rate, periods, amount, first period, last period, 1 at the start', 'The interest paid over several periods.', part(ipmt)); def('CUMPRINC', 'nnnnni', 'rate, periods, amount, first period, last period, 1 at the start', 'The principal paid over several periods.', part((r, k, n, v, f, t) => pmt(r, n, v, f, t) - ipmt(r, k, n, v, f, t)));
def('ISPMT', 'nnnn', 'rate, period, periods, amount', 'The interest in one period when the principal is paid back in equal parts.', (r, k, n, v) => (n === 0 ? E.DIV : v * r * (k / n - 1)));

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
def('RATE', 'nnn/nnn', 'periods, payment, amount, [future value], [1 at the start], [guess]', 'The interest rate per period.', (n, p, v, f = 0, t = 0, g = 0.1) => { need(n > 0); return zero((r) => (Math.abs(r) < 1e-12 ? v + p * n + f : -fv(r, n, p, v, t) + f), g); });
const flows = (v) => { const l = v.filter((x) => typeof x === 'number'); return l; };
def('NPV', 'n(l)', 'rate, amounts, …', 'The net present value. The first amount is one period from now.', (r, ...l) => { if (r === -1) return E.DIV; let s = 0, g = 1; for (const x of l.flat()) s += x / (g *= 1 + r); return s; });
def('IRR', 'm/n', 'amounts, [guess]', 'The internal rate of return.', (m, g = 0.1) => { const bad = m.d.find(isErr); if (bad) return bad; const l = flows(m.d); need(l.some((x) => x > 0) && l.some((x) => x < 0)); return zero((r) => { let s = 0; for (let i = l.length - 1; i >= 0; i--) s = s / (1 + r) + l[i]; return s; }, g); });
def('MIRR', 'mnn', 'amounts, finance rate, reinvest rate', 'The internal rate of return with different rates for borrowing and reinvesting.', (m, a, b) => { const l = flows(m.d), n = l.length; if (!l.some((x) => x > 0) || !l.some((x) => x < 0)) return E.DIV; let p = 0, q = 0; l.forEach((x, i) => { if (x >= 0) p += x * (1 + b) ** (n - 1 - i); else q += x / (1 + a) ** i; }); return (p / -q) ** (1 / (n - 1)) - 1; });
const dated = (m, t) => { const v = m.d.map((x) => { x = toNum(x); if (isErr(x)) throw x; return x; }), d = t.d.map((x) => { x = toNum(x); if (isErr(x)) throw x; return day(x); }); need(v.length === d.length && d.every((x) => x >= d[0])); return [v, d]; };
def('XNPV', 'nmm', 'rate, amounts, dates', 'The net present value of amounts on specific dates.', (r, m, t) => { need(r > -1); const [v, d] = dated(m, t); return v.reduce((s, x, i) => s + x / (1 + r) ** ((d[i] - d[0]) / 365), 0); });
def('XIRR', 'mm/n', 'amounts, dates, [guess]', 'The internal rate of return of amounts on specific dates.', (m, t, g = 0.1) => { need(g > -1); const [v, d] = dated(m, t); need(v.some((x) => x > 0) && v.some((x) => x < 0)); return zero((r) => v.reduce((s, x, i) => s + x / (1 + r) ** ((d[i] - d[0]) / 365), 0), g); });
def('EFFECT', 'ni', 'rate, periods per year', 'The effective annual interest rate.', (r, n) => (r <= 0 || n < 1 ? E.NUM : (1 + r / n) ** n - 1)); def('NOMINAL', 'ni', 'rate, periods per year', 'The nominal annual interest rate.', (r, n) => (r <= 0 || n < 1 ? E.NUM : ((1 + r) ** (1 / n) - 1) * n));
def('RRI', 'nnn', 'periods, start, end', 'The growth rate per period from a start value to an end value.', (n, a, b) => (n <= 0 || a === 0 ? E.NUM : (b / a) ** (1 / n) - 1)); def('PDURATION', 'nnn', 'rate, start, end', 'The number of periods an investment needs to reach a value.', (r, a, b) => (r <= 0 || a <= 0 || b <= 0 ? E.NUM : (Math.log(b) - Math.log(a)) / Math.log(1 + r)));
def('FVSCHEDULE', 'nl', 'amount, rates', 'The future value with a different rate each period.', (v, l) => l.reduce((x, r) => x * (1 + r), v));
def('DOLLARDE', 'ni', 'price, fraction', 'Converts a price written as a fraction to a decimal, such as 1.02 for 1 and 2/16.', (x, n) => { if (n < 0) return E.NUM; if (n === 0) return E.DIV; const w = Math.trunc(x); return w + (x - w) * 10 ** Math.ceil(Math.log10(n)) / n; }); def('DOLLARFR', 'ni', 'price, fraction', 'Converts a decimal price to a fraction. The inverse of DOLLARDE.', (x, n) => { if (n < 0) return E.NUM; if (n === 0) return E.DIV; const w = Math.trunc(x); return w + (x - w) * n / 10 ** Math.ceil(Math.log10(n)); });

// ---- things that lose their worth ---------------------------------------------------------------------------------------------

def('SLN', 'nnn', 'cost, salvage value, periods', 'Straight-line depreciation for one period.', (c, s, n) => (n === 0 ? E.DIV : (c - s) / n)); def('SYD', 'nnnn', 'cost, salvage value, periods, period', 'Sum-of-years’-digits depreciation for one period.', (c, s, n, k) => (n <= 0 || k < 1 || k > n ? E.NUM : (c - s) * (n - k + 1) * 2 / (n * (n + 1))));
def('DB', 'nnnn/i', 'cost, salvage value, periods, period, [months in the first year]', 'Fixed declining-balance depreciation for one period.', (c, s, n, k, m = 12) => { need(c >= 0 && s >= 0 && n > 0 && k >= 1 && k <= n + (m < 12 ? 1 : 0) && m >= 1 && m <= 12); if (c === 0) return 0; const r = Sheets.round(1 - (s / c) ** (1 / n), 3); let sum = 0, x = 0; for (let i = 1; i <= k; i++) { x = i === 1 ? c * r * m / 12 : i > n ? (c - sum) * r * (12 - m) / 12 : (c - sum) * r; sum += x; } return x; });
const ddb = (c, s, n, k, f = 2) => { let x = 0, v = c; for (let i = 1; i <= k; i++) { x = Math.min(v * f / n, Math.max(0, v - s)); v -= x; } return x; };
def('DDB', 'nnnn/n', 'cost, salvage value, periods, period, [factor]', 'Double declining-balance depreciation for one period.', (c, s, n, k, f = 2) => { need(c >= 0 && s >= 0 && n > 0 && k > 0 && k <= n && f > 0 && n < 1e6); if (f >= n) f = n; const r = f / n, was = c * (1 - r) ** (k - 1), is = c * (1 - r) ** k; return Math.max(0, Math.min(was - Math.max(is, s), was - s)); });
def('VDB', 'nnnnn/nb', 'cost, salvage value, periods, from, to, [factor], [no switch]', 'Declining-balance depreciation between two periods.', (c, s, n, a, b, f = 2, never = false) => {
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
def('AMORLINC', 'nnnnin/i', 'cost, settlement, first period end, salvage value, period, rate, [day count]', 'Straight-line depreciation by the French accounting system.', amor((c, f, s, k, r) => { const one = c * r, first = f * r * c, all = c - s, n = Math.trunc((all - first) / one); return k === 0 ? Math.min(first, all) : k <= n ? one : k === n + 1 ? all - one * n - first : 0; }));
def('AMORDEGRC', 'nnnnin/i', 'cost, settlement, first period end, salvage value, period, rate, [day count]', 'Declining-balance depreciation by the French accounting system.', amor((c, f, s, k, r) => { const life = 1 / r, q = life < 3 ? 1 : life < 5 ? 1.5 : life <= 6 ? 2 : 2.5, rate = r * q, rnd = (x) => Math.round(x); let x = rnd(f * rate * c), v = c - x, rest = v - s; for (let i = 0; i < k; i++) { x = rnd(rate * v); rest -= x; if (rest < 0) { return k - i <= 1 ? rnd(v * 0.5) : 0; } v -= x; } return x; }));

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
const cp = (name, what, f) => def(name, 'nni/i', 'settlement, maturity, payments per year, [day count]', what, (s, m, k, b = 0) => f(coupons(s, m, k, b)));
cp('COUPNUM', 'The number of coupons until maturity.', (c) => c.n); cp('COUPPCD', 'The coupon date before settlement.', (c) => c.last); cp('COUPNCD', 'The coupon date after settlement.', (c) => c.next); cp('COUPDAYBS', 'The number of days from the last coupon to settlement.', (c) => c.a); cp('COUPDAYS', 'The number of days in the coupon period.', (c) => c.days); cp('COUPDAYSNC', 'The number of days from settlement to the next coupon.', (c) => c.left);
function price(s, m, r, y, red, f, b) {
  const c = coupons(s, m, f, b), k = 100 * r / f, w = c.left / c.days, acc = k * c.a / c.days;
  if (c.n === 1) return (red + k) / (1 + w * y / f) - acc;
  let p = red / (1 + y / f) ** (c.n - 1 + w); for (let i = 0; i < c.n; i++) p += k / (1 + y / f) ** (i + w);
  return p - acc;
}
def('PRICE', 'nnnnni/i', 'settlement, maturity, rate, yield, redemption, payments per year, [day count]', 'The price of a bond per 100 of face value.', (s, m, r, y, red, f, b = 0) => { need(r >= 0 && y >= 0 && red > 0); return price(s, m, r, y, red, f, b); });
def('YIELD', 'nnnnni/i', 'settlement, maturity, rate, price, redemption, payments per year, [day count]', 'The yield of a bond.', (s, m, r, p, red, f, b = 0) => { need(r >= 0 && p > 0 && red > 0); return zero((y) => price(s, m, r, y, red, f, b) - p, 0.05, -f); });
function duration(s, m, r, y, f, b) { need(r >= 0 && y >= 0); const c = coupons(s, m, f, b), w = c.left / c.days, k = 100 * r / f; let p = 0, t = 0; for (let i = 0; i < c.n; i++) { const v = (k + (i === c.n - 1 ? 100 : 0)) / (1 + y / f) ** (i + w); p += v; t += v * (i + w); } return t / p / f; }
def('DURATION', 'nnnni/i', 'settlement, maturity, rate, yield, payments per year, [day count]', 'The Macaulay duration of a bond.', (s, m, r, y, f, b = 0) => duration(s, m, r, y, f, b)); def('MDURATION', 'nnnni/i', 'settlement, maturity, rate, yield, payments per year, [day count]', 'The modified duration of a bond.', (s, m, r, y, f, b = 0) => duration(s, m, r, y, f, b) / (1 + y / f));
const span = (s, m, b) => { basis(b); s = day(s); m = day(m); need(s < m); return yearPart(s, m, b); };
def('DISC', 'nnnn/i', 'settlement, maturity, price, redemption, [day count]', 'The discount rate of a security.', (s, m, p, r, b = 0) => { need(p > 0 && r > 0); return (r - p) / r / span(s, m, b); }); def('INTRATE', 'nnnn/i', 'settlement, maturity, investment, redemption, [day count]', 'The interest rate of a fully invested security.', (s, m, p, r, b = 0) => { need(p > 0 && r > 0); return (r - p) / p / span(s, m, b); });
def('RECEIVED', 'nnnn/i', 'settlement, maturity, investment, discount, [day count]', 'The amount paid at maturity for a fully invested security.', (s, m, p, d, b = 0) => { need(p > 0 && d > 0); const x = 1 - d * span(s, m, b); return x <= 0 ? E.NUM : p / x; }); def('PRICEDISC', 'nnnn/i', 'settlement, maturity, discount, redemption, [day count]', 'The price of a discounted security.', (s, m, d, r, b = 0) => { need(d > 0 && r > 0); return r - d * r * span(s, m, b); }); def('YIELDDISC', 'nnnn/i', 'settlement, maturity, price, redemption, [day count]', 'The annual yield of a discounted security.', (s, m, p, r, b = 0) => { need(p > 0 && r > 0); return (r / p - 1) / span(s, m, b); });
def('PRICEMAT', 'nnnnn/i', 'settlement, maturity, issued, rate, yield, [day count]', 'The price of a security that pays interest at maturity.', (s, m, i, r, y, b = 0) => { need(r >= 0 && y >= 0); const im = yearPart(i, m, b), sm = span(s, m, b), is = yearPart(i, s, b); return (100 + im * r * 100) / (1 + sm * y) - is * r * 100; }); def('YIELDMAT', 'nnnnn/i', 'settlement, maturity, issued, rate, price, [day count]', 'The annual yield of a security that pays interest at maturity.', (s, m, i, r, p, b = 0) => { need(r >= 0 && p > 0); const im = yearPart(i, m, b), sm = span(s, m, b), is = yearPart(i, s, b); return ((1 + im * r) / (p / 100 + is * r) - 1) / sm; });
def('ACCRINTM', 'nnnn/i', 'issued, maturity, rate, amount, [day count]', 'The accrued interest of a security that pays interest at maturity.', (i, m, r, v, b = 0) => { need(r > 0 && v > 0); return v * r * span(i, m, b); });
def('ACCRINT', 'nnnnni/ib', 'issued, first interest, settlement, rate, amount, payments per year, [day count], [from the start]', 'The accrued interest of a security that pays interest regularly.', (i, first, s, r, v, f, b = 0) => { need(r > 0 && v > 0); freq(f); basis(b); i = day(i); s = day(s); need(i < s); return v * r * yearPart(i, s, b); });
const bill = (s, m) => { s = day(s); m = day(m); need(s < m && m - s <= 366); return m - s; };
def('TBILLPRICE', 'nnn', 'settlement, maturity, discount', 'The price of a Treasury bill.', (s, m, d) => { need(d > 0); const p = 100 * (1 - d * bill(s, m) / 360); return p < 0 ? E.NUM : p; }); def('TBILLYIELD', 'nnn', 'settlement, maturity, price', 'The yield of a Treasury bill.', (s, m, p) => { need(p > 0); return (100 - p) / p * 360 / bill(s, m); });
def('TBILLEQ', 'nnn', 'settlement, maturity, discount', 'The bond-equivalent yield of a Treasury bill.', (s, m, d) => { need(d > 0); const n = bill(s, m); if (n <= 182) return 365 * d / (360 - d * n); const p = (100 - d * 100 * n / 360) / 100, y = n === 366 ? 366 : 365, t = n / y; return (-2 * t + 2 * Math.sqrt(t * t - (2 * t - 1) * (1 - 1 / p))) / (2 * t - 1); });

if (typeof module !== 'undefined') module.exports = Sheets;
})();
