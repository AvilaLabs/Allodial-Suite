// Statistics, probability and engineering. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./functions.js') : globalThis.Sheets;
const { E, Err, Arr, Ref, def, alias, isErr, toNum, toText, need, sumOf: sum, meanOf: mean, flatten: flat, loose, numeric, choose, invert, fifteen, toArr } = Sheets;
const up = (a) => [...a].sort((x, y) => x - y);
const one = (name, kinds, words, what, does, more) => def(name, kinds, words, what, does, more);

// ---- mean, spread and order -------------------------------------------------------------------------------------------

const devsq = (a) => { const m = mean(a); let s = 0; for (const x of a) s += (x - m) ** 2; return s; };
const varS = (a) => (a.length < 2 ? E.DIV : devsq(a) / (a.length - 1)), varP = (a) => (a.length ? devsq(a) / a.length : E.DIV);
const root = (v) => (isErr(v) ? v : Math.sqrt(v));
def('VAR.S', '(l)', 'number, …', 'The variance of a sample.', (...a) => varS(flat(a))); alias('VAR', 'VAR.S');
def('VAR.P', '(l)', 'number, …', 'The variance of a whole population.', (...a) => varP(flat(a))); alias('VARP', 'VAR.P');
def('STDEV.S', '(l)', 'number, …', 'The standard deviation of a sample.', (...a) => root(varS(flat(a)))); alias('STDEV', 'STDEV.S');
def('STDEV.P', '(l)', 'number, …', 'The standard deviation of a whole population.', (...a) => root(varP(flat(a)))); alias('STDEVP', 'STDEV.P');
def('VARA', '!(a)', 'value, …', 'The variance of a sample, counting text as 0.', (X, ...a) => varS(loose(X, a))); def('VARPA', '!(a)', 'value, …', 'The variance of a whole population, counting text as 0.', (X, ...a) => varP(loose(X, a)));
def('STDEVA', '!(a)', 'value, …', 'The standard deviation of a sample, counting text as 0.', (X, ...a) => root(varS(loose(X, a)))); def('STDEVPA', '!(a)', 'value, …', 'The standard deviation of a whole population, counting text as 0.', (X, ...a) => root(varP(loose(X, a))));
def('DEVSQ', '(l)', 'number, …', 'The sum of the squared deviations from the mean.', (...a) => { const l = flat(a); return l.length ? devsq(l) : E.NUM; });
def('AVEDEV', '(l)', 'number, …', 'The average distance from the mean.', (...a) => { const l = flat(a); if (!l.length) return E.NUM; const m = mean(l); return sum(l.map((x) => Math.abs(x - m))) / l.length; });
def('GEOMEAN', '(l)', 'number, …', 'The geometric mean.', (...a) => { const l = flat(a); return !l.length || l.some((x) => x <= 0) ? E.NUM : Math.exp(sum(l.map(Math.log)) / l.length); });
def('HARMEAN', '(l)', 'number, …', 'The harmonic mean.', (...a) => { const l = flat(a); return !l.length || l.some((x) => x <= 0) ? E.NUM : l.length / sum(l.map((x) => 1 / x)); });
const middle = (s) => { const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
def('MEDIAN', '(l)', 'number, …', 'The median.', (...a) => { const l = up(flat(a)); return l.length ? middle(l) : E.NUM; });
const often = (l) => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); let most = 1; for (const k of n.values()) most = Math.max(most, k); return most === 1 ? [] : [...n].filter(([, k]) => k === most).map(([x]) => x); };
def('MODE.SNGL', '(l)', 'number, …', 'The most common number.', (...a) => often(flat(a))[0] ?? E.NA); alias('MODE', 'MODE.SNGL');
def('MODE.MULT', '(l)', 'number, …', 'All of the most common numbers.', (...a) => { const m = often(flat(a)); return m.length ? new Arr(m.length, 1, m) : E.NA; });
def('LARGE', 'ln', 'numbers, position', 'The largest number, or the second largest, third largest and so on.', (a, k) => { k = Math.ceil(k); return k < 1 || k > a.length ? E.NUM : up(a)[a.length - k]; });
def('SMALL', 'ln', 'numbers, position', 'The smallest number, or the second smallest, third smallest and so on.', (a, k) => { k = Math.ceil(k); return k < 1 || k > a.length ? E.NUM : up(a)[k - 1]; });
const inc = (a, p) => { if (!a.length || p < 0 || p > 1) return E.NUM; const s = up(a), k = p * (s.length - 1), i = Math.floor(fifteen(k)); return i + 1 < s.length ? s[i] + (k - i) * (s[i + 1] - s[i]) : s[i]; };
const exc = (a, p) => { const n = a.length, k = p * (n + 1); if (!n || p <= 0 || p >= 1 || fifteen(k) < 1 || fifteen(k) > n) return E.NUM; const s = up(a), i = Math.floor(fifteen(k)); return i < n ? s[i - 1] + (k - i) * (s[i] - s[i - 1]) : s[n - 1]; };
def('PERCENTILE.INC', 'ln', 'numbers, fraction', 'The percentile, from 0 to 1.', inc); alias('PERCENTILE', 'PERCENTILE.INC'); def('PERCENTILE.EXC', 'ln', 'numbers, fraction', 'The percentile, not including 0 and 1.', exc);
def('QUARTILE.INC', 'li', 'numbers, quarter', 'The quartile, from 0 to 4.', (a, q) => (q < 0 || q > 4 ? E.NUM : inc(a, q / 4))); alias('QUARTILE', 'QUARTILE.INC'); def('QUARTILE.EXC', 'li', 'numbers, quarter', 'The quartile, from 1 to 3.', (a, q) => (q < 1 || q > 3 ? E.NUM : exc(a, q / 4)));
const cutTo = (x, n) => { const p = 10 ** n; return Math.floor(fifteen(x * p)) / p; };
const rankIn = (a, x) => { const s = up(a); if (!s.length || x < s[0] || x > s.at(-1)) return null; let i = 0; while (i < s.length && s[i] < x) i++; return s[i] === x ? i : i - 1 + (x - s[i - 1]) / (s[i] - s[i - 1]); };
def('PERCENTRANK.INC', 'ln/i', 'numbers, value, [digits]', 'The percent rank of a value, from 0 to 1.', (a, x, n = 3) => { if (n < 1) return E.NUM; const k = rankIn(a, x); return k === null ? E.NA : a.length === 1 ? 1 : cutTo(k / (a.length - 1), n); }); alias('PERCENTRANK', 'PERCENTRANK.INC');
def('PERCENTRANK.EXC', 'ln/i', 'numbers, value, [digits]', 'The percent rank of a value, not including 0 and 1.', (a, x, n = 3) => { if (n < 1) return E.NUM; const k = rankIn(a, x); return k === null ? E.NA : cutTo((k + 1) / (a.length + 1), n); });
const rank = (half) => (x, a, way = 0) => { let n = 0, same = 0; for (const y of a) if (y === x) same++; else if (way ? y < x : y > x) n++; return same ? n + 1 + (half ? (same - 1) / 2 : 0) : E.NA; };
def('RANK.EQ', 'nl/i', 'number, numbers, [1 from the smallest]', 'The rank of a number in a list.', rank(false)); alias('RANK', 'RANK.EQ'); def('RANK.AVG', 'nl/i', 'number, numbers, [1 from the smallest]', 'The rank of a number in a list. Ties get the average rank.', rank(true));
def('TRIMMEAN', 'ln', 'numbers, fraction', 'The mean without the highest and lowest values.', (a, p) => { if (p < 0 || p >= 1 || !a.length) return E.NUM; const k = Math.floor(fifteen(a.length * p / 2)), s = up(a); return mean(s.slice(k, s.length - k)); });
def('FREQUENCY', 'll', 'numbers, intervals', 'How many numbers fall into each interval.', (a, b) => { const s = up(b), d = Array(s.length + 1).fill(0); for (const x of a) { let i = 0; while (i < s.length && x > s[i]) i++; d[i]++; } return new Arr(d.length, 1, d); });
def('SKEW', '(l)', 'number, …', 'The skewness of a sample.', (...a) => { const l = flat(a), n = l.length; if (n < 3) return E.DIV; const m = mean(l), s = root(varS(l)); return s === 0 ? E.DIV : n / ((n - 1) * (n - 2)) * sum(l.map((x) => ((x - m) / s) ** 3)); });
def('SKEW.P', '(l)', 'number, …', 'The skewness of a whole population.', (...a) => { const l = flat(a), n = l.length; if (n < 3) return E.DIV; const m = mean(l), s = root(varP(l)); return s === 0 ? E.DIV : sum(l.map((x) => ((x - m) / s) ** 3)) / n; });
def('KURT', '(l)', 'number, …', 'The kurtosis.', (...a) => { const l = flat(a), n = l.length; if (n < 4) return E.DIV; const m = mean(l), s = root(varS(l)); return s === 0 ? E.DIV : n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * sum(l.map((x) => ((x - m) / s) ** 4)) - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3)); });
def('STANDARDIZE', 'nnn', 'number, mean, standard deviation', 'How many standard deviations a number is from the mean.', (x, m, s) => (s <= 0 ? E.NUM : (x - m) / s));

// ---- two rows of numbers ---------------------------------------------------------------------------------------------------

/** Pairs where both are numbers. */
function pairs(a, b) { if (a.d.length !== b.d.length) throw E.NA; const x = [], y = []; for (let i = 0; i < a.d.length; i++) { const p = a.d[i], q = b.d[i]; if (isErr(p)) throw p; if (isErr(q)) throw q; if (typeof p === 'number' && typeof q === 'number') { x.push(p); y.push(q); } } return [x, y]; }
const together = (x, y) => { const p = mean(x), q = mean(y); let s = 0; for (let i = 0; i < x.length; i++) s += (x[i] - p) * (y[i] - q); return s; };
const two = (name, what, f, words = 'numbers, numbers') => def(name, 'mm', words, what, (a, b) => { const [x, y] = pairs(a, b); if (!x.length) return E.DIV; return f(x, y); });
const correl = (x, y) => { const d = Math.sqrt(devsq(x) * devsq(y)); return d === 0 ? E.DIV : together(x, y) / d; };
two('CORREL', 'The correlation between two sets of numbers, from −1 to 1.', correl); two('PEARSON', 'The Pearson correlation between two sets of numbers, from −1 to 1.', correl); two('RSQ', 'The square of the Pearson correlation.', (y, x) => { const r = correl(x, y); return isErr(r) ? r : r * r; }, 'y, x');
two('COVARIANCE.P', 'The covariance of a whole population.', (x, y) => together(x, y) / x.length); alias('COVAR', 'COVARIANCE.P'); two('COVARIANCE.S', 'The covariance of a sample.', (x, y) => (x.length < 2 ? E.DIV : together(x, y) / (x.length - 1)));
const slope = (y, x) => { const d = devsq(x); return d === 0 ? E.DIV : together(x, y) / d; };
const start = (y, x) => { const k = slope(y, x); return isErr(k) ? k : mean(y) - k * mean(x); };
two('SLOPE', 'The slope of the line that best fits the points.', slope, 'y, x'); two('INTERCEPT', 'Where the line that best fits the points crosses the y-axis.', start, 'y, x');
two('STEYX', 'The standard error of the predicted y values.', (y, x) => { const n = x.length; if (n < 3 || devsq(x) === 0) return E.DIV; return Math.sqrt(Math.max(0, devsq(y) - together(x, y) ** 2 / devsq(x)) / (n - 2)); }, 'y, x');
def('FORECAST.LINEAR', 'nmm', 'x, known y, known x', 'Predicts y for a new x with a straight line.', (x, a, b) => { const [y, z] = pairs(a, b); if (!y.length) return E.DIV; const k = slope(y, z); return isErr(k) ? k : mean(y) + k * (x - mean(z)); }); alias('FORECAST', 'FORECAST.LINEAR');
/** The best line or plane through points. Rows of `x` are points. Columns that say nothing new get 0. */
function fitLine(y, x, free) {
  const n = y.length, k = x[0].length, off = free ? Array.from({ length: k }, (_, j) => mean(x.map((r) => r[j]))) : Array(k).fill(0), my = free ? mean(y) : 0;
  const q = x.map((r) => r.map((v, j) => v - off[j])), b = y.map((v) => v - my), R = [], used = [], beta = Array(k).fill(0);
  const cols = Array.from({ length: k }, (_, j) => q.map((r) => r[j]));
  for (let j = 0; j < k; j++) { // Gram and Schmidt, twice for exactness
    let v = cols[j].slice(); const size = Math.sqrt(sum(v.map((z) => z * z))), row = [];
    for (let t = 0; t < 2; t++) used.forEach((u, i) => { const p = sum(v.map((z, m) => z * u.v[m])); row[i] = (row[i] || 0) + p; v = v.map((z, m) => z - p * u.v[m]); });
    const len = Math.sqrt(sum(v.map((z) => z * z)));
    if (len <= 1e-10 * size || len === 0) continue;
    R.push([...Array.from({ length: used.length }, (_, i) => row[i] || 0), len]); used.push({ j, v: v.map((z) => z / len) });
  }
  const p = used.map((u) => sum(b.map((z, m) => z * u.v[m]))), m = used.length, sol = Array(m).fill(0);
  for (let i = m - 1; i >= 0; i--) { let s = p[i]; for (let j = i + 1; j < m; j++) s -= R[j][i] * sol[j]; sol[i] = s / R[i][i]; }
  used.forEach((u, i) => (beta[u.j] = sol[i]));
  const c = free ? my - sum(beta.map((v, j) => v * off[j])) : 0;
  let left = 0; for (let i = 0; i < n; i++) left += (y[i] - c - sum(beta.map((v, j) => v * x[i][j]))) ** 2;
  const total = sum(b.map((z) => z * z)), df = n - m - (free ? 1 : 0), se = df > 0 ? Math.sqrt(left / df) : 0;
  // The inverse of R gives the errors of the factors.
  const inv = Array.from({ length: m }, () => Array(m).fill(0));
  for (let e = 0; e < m; e++) for (let i = e; i >= 0; i--) { let s = +(i === e); for (let j = i + 1; j <= e; j++) s -= R[j][i] * inv[j][e]; inv[i][e] = s / R[i][i]; }
  const seb = Array(k).fill(0); used.forEach((u, i) => (seb[u.j] = se * Math.sqrt(sum(inv[i].map((z) => z * z)))));
  let ce = 0;
  if (free) { const w = used.map((u, i) => sum(inv.map((r, a) => r[i] * off[used[a].j]))); ce = se * Math.sqrt(1 / n + sum(w.map((z) => z * z))); }
  return { beta, c, se, seb, ce, r2: total === 0 ? 1 : 1 - left / total, F: left === 0 ? E.NUM : (total - left) / m / (left / df), df, reg: total - left, left };
}
function known(y, x) {
  numeric(y); const n = y.d.length;
  if (!x) return { y: y.d, x: y.d.map((_, i) => [i + 1]), down: y.w === 1 };
  numeric(x);
  if (x.h === y.h && x.w === y.w) return { y: y.d, x: x.d.map((v) => [v]), down: y.w === 1 };
  if (y.w === 1 && x.h === n) return { y: y.d, x: x.rows(), down: true };
  if (y.h === 1 && x.w === n) return { y: y.d, x: Array.from({ length: n }, (_, c) => Array.from({ length: x.h }, (_, r) => x.at(r, c))), down: false };
  throw E.REF;
}
const line = (exp) => (y, x, free = true, more = false) => {
  const k = known(y, x); if (exp) { if (k.y.some((v) => v <= 0)) return E.NUM; k.y = k.y.map(Math.log); }
  const f = fitLine(k.y, k.x, free), g = exp ? Math.exp : (v) => v, first = [...f.beta.map(g).reverse(), g(f.c)];
  if (!more) return Arr.of([first]);
  const pad = (r) => [...r, ...Array(first.length - r.length).fill(E.NA)];
  return Arr.of([first, [...[...f.seb].reverse(), free ? f.ce : E.NA], pad([f.r2, f.se]), pad([f.F, f.df]), pad([f.reg, f.left])]);
};
def('LINEST', 'm/mbb', 'known y, [known x], [constant], [statistics]', 'The straight line that best fits the points.', line(false)); def('LOGEST', 'm/mbb', 'known y, [known x], [constant], [statistics]', 'The exponential curve that best fits the points.', line(true));
const along = (exp) => (y, x, nx, free = true) => {
  const k = known(y, x); if (exp) { if (k.y.some((v) => v <= 0)) return E.NUM; k.y = k.y.map(Math.log); }
  const f = fitLine(k.y, k.x, free), n = k.x[0].length, g = (r) => { const v = f.c + sum(f.beta.map((b, i) => b * r[i])); return exp ? Math.exp(v) : v; };
  const w = nx ? numeric(nx) : x || new Arr(k.down ? k.y.length : 1, k.down ? 1 : k.y.length, k.y.map((_, i) => i + 1));
  if (n === 1) return new Arr(w.h, w.w, w.d.map((v) => g([v])));
  if (k.down) { need(w.w === n, E.REF); return new Arr(w.h, 1, w.rows().map(g)); }
  need(w.h === n, E.REF); return new Arr(1, w.w, Array.from({ length: w.w }, (_, c) => g(Array.from({ length: n }, (_, r) => w.at(r, c)))));
};
def('TREND', 'm/mmb', 'known y, [known x], [new x], [constant]', 'Predicts values along a straight line.', along(false)); def('GROWTH', 'm/mmb', 'known y, [known x], [new x], [constant]', 'Predicts values along an exponential curve.', along(true));
def('PROB', 'mmn/n', 'values, probabilities, from, [to]', 'The probability that a value is between two limits.', (x, p, a, b = a) => { if (x.d.length !== p.d.length) return E.NA; numeric(p); if (p.d.some((v) => v <= 0 || v > 1) || Math.abs(sum(p.d) - 1) > 1e-9) return E.NUM; let s = 0; x.d.forEach((v, i) => { if (v >= a && v <= b) s += p.d[i]; }); return s; });

// ---- special functions ------------------------------------------------------------------------------------------------------------

const LAN = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function gammaln(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - gammaln(1 - x);
  if (x > 1e6) return (x - 0.5) * Math.log(x) - x + 0.918938533204672742 + 1 / (12 * x) - 1 / (360 * x ** 3);
  x -= 1; let a = LAN[0]; const t = x + 7.5; for (let i = 1; i < 9; i++) a += LAN[i] / (x + i);
  return 0.918938533204672742 + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function gamma(x) { if (Number.isInteger(x)) { if (x <= 0) return NaN; if (x < 171) { let p = 1; for (let i = 2; i < x; i++) p *= i; return p; } } if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x)); return Math.exp(gammaln(x)); }
/** The lower incomplete gamma function, from 0 to 1. `rest` gives 1 minus it without losing digits. */
function gammaP(a, x, rest = false) {
  if (x <= 0) return rest ? 1 : 0;
  if (x === Infinity) return rest ? 0 : 1;
  const front = Math.exp(a * Math.log(x) - x - gammaln(a));
  if (x < a + 1) { let t = 1 / a, s = t; for (let n = 1; n < 100000; n++) { t *= x / (a + n); s += t; if (t < s * 1e-17) break; } return rest ? 1 - s * front : s * front; }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 100000; i++) { const an = -i * (i - a); b += 2; d = 1 / (an * d + b || 1e-300); c = b + an / c || 1e-300; const k = d * c; h *= k; if (Math.abs(k - 1) < 1e-16) break; }
  return rest ? front * h : 1 - front * h;
}
/** The incomplete beta function, from 0 to 1. */
function betaI(x, a, b) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaI(1 - x, b, a);
  const front = Math.exp(gammaln(a + b) - gammaln(a) - gammaln(b) + a * Math.log(x) + b * Math.log1p(-x)) / a;
  let c = 1, d = 1 / (1 - (a + b) * x / (a + 1) || 1e-300), h = d;
  for (let m = 1; m < 100000; m++) {
    let n = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)); d = 1 / (1 + n * d || 1e-300); c = 1 + n / c || 1e-300; h *= d * c;
    n = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1)); d = 1 / (1 + n * d || 1e-300); c = 1 + n / c || 1e-300; const k = d * c; h *= k;
    if (Math.abs(k - 1) < 1e-16) break;
  }
  return front * h;
}
const erf = (x) => (x < 0 ? -gammaP(0.5, x * x) : gammaP(0.5, x * x)), erfc = (x) => (x < 0 ? 1 + gammaP(0.5, x * x) : gammaP(0.5, x * x, true));
const phi = (z) => erfc(-z / Math.SQRT2) / 2, bell = (z) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
/** The place where a rising function reaches `p`. */
function solve(f, p, a, b) {
  if (b === Infinity) { b = Math.max(1, a * 2 + 1); for (let i = 0; f(b) < p && i < 1100; i++) b = b * 2; }
  if (a === -Infinity) { a = -1; for (let i = 0; f(a) > p && i < 1100; i++) a *= 2; }
  let x = (a + b) / 2;
  for (let i = 0; i < 400; i++) { x = (a + b) / 2; if (x === a || x === b) break; if (f(x) < p) a = x; else b = x; }
  return x;
}
function invPhi(p) {
  if (p === 0.5) return 0;
  const q = Math.min(p, 1 - p), t = Math.sqrt(-2 * Math.log(q));
  let z = -(t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t ** 3));
  for (let i = 0; i < 6; i++) { const e = (phi(z) - q) / bell(z), d = e / (1 + z * e / 2); z -= d; if (Math.abs(d) < 1e-16 * Math.abs(z)) break; }
  return p < 0.5 ? z : -z;
}
const good = (...a) => a.every(Boolean) || (() => { throw E.NUM; })();
def('GAMMA', 'n', 'number', 'The gamma function.', (x) => (x <= 0 && Number.isInteger(x) ? E.NUM : gamma(x))); def('GAMMALN', 'n', 'number', 'The natural logarithm of the gamma function.', (x) => (x <= 0 ? E.NUM : x === 1 || x === 2 ? 0 : gammaln(x))); alias('GAMMALN.PRECISE', 'GAMMALN');
def('ERF', 'n/n', 'to, [other end]', 'The error function.', (a, b) => (b === undefined ? erf(a) : erf(b) - erf(a))); def('ERF.PRECISE', 'n', 'number', 'The error function.', erf); def('ERFC', 'n', 'number', 'The complementary error function.', erfc); alias('ERFC.PRECISE', 'ERFC');
def('PHI', 'n', 'number', 'The density of the standard normal distribution.', bell); def('GAUSS', 'n', 'number', 'The probability of a value between the mean and z standard deviations above it.', (z) => erf(z / Math.SQRT2) / 2);
def('FISHER', 'n', 'number', 'The Fisher transformation.', (x) => (Math.abs(x) >= 1 ? E.NUM : Math.atanh(x))); def('FISHERINV', 'n', 'number', 'The inverse of FISHER.', Math.tanh);

// ---- distributions -------------------------------------------------------------------------------------------------------------------

def('NORM.S.DIST', 'nb', 'z, cumulative', 'The standard normal distribution.', (z, c) => (c ? phi(z) : bell(z))); def('NORMSDIST', 'n', 'z', 'The cumulative standard normal distribution.', phi);
def('NORM.DIST', 'nnnb', 'number, mean, standard deviation, cumulative', 'The normal distribution.', (x, m, s, c) => (s <= 0 ? E.NUM : c ? phi((x - m) / s) : bell((x - m) / s) / s)); alias('NORMDIST', 'NORM.DIST');
def('NORM.S.INV', 'n', 'probability', 'The inverse of NORM.S.DIST.', (p) => (p <= 0 || p >= 1 ? E.NUM : invPhi(p))); alias('NORMSINV', 'NORM.S.INV');
def('NORM.INV', 'nnn', 'probability, mean, standard deviation', 'The inverse of NORM.DIST.', (p, m, s) => (p <= 0 || p >= 1 || s <= 0 ? E.NUM : m + s * invPhi(p))); alias('NORMINV', 'NORM.INV');
def('LOGNORM.DIST', 'nnnb', 'number, mean, standard deviation, cumulative', 'The lognormal distribution.', (x, m, s, c) => { good(x > 0, s > 0); const z = (Math.log(x) - m) / s; return c ? phi(z) : bell(z) / (s * x); }); def('LOGNORMDIST', 'nnn', 'number, mean, standard deviation', 'The cumulative lognormal distribution.', (x, m, s) => { good(x > 0, s > 0); return phi((Math.log(x) - m) / s); });
def('LOGNORM.INV', 'nnn', 'probability, mean, standard deviation', 'The inverse of LOGNORM.DIST.', (p, m, s) => { good(p > 0, p < 1, s > 0); return Math.exp(m + s * invPhi(p)); }); alias('LOGINV', 'LOGNORM.INV');
def('EXPON.DIST', 'nnb', 'number, rate, cumulative', 'The exponential distribution.', (x, l, c) => { good(x >= 0, l > 0); return c ? -Math.expm1(-l * x) : l * Math.exp(-l * x); }); alias('EXPONDIST', 'EXPON.DIST');
def('WEIBULL.DIST', 'nnnb', 'number, shape, scale, cumulative', 'The Weibull distribution.', (x, a, b, c) => { good(x >= 0, a > 0, b > 0); const t = (x / b) ** a; return c ? -Math.expm1(-t) : a / b * (x / b) ** (a - 1) * Math.exp(-t); }); alias('WEIBULL', 'WEIBULL.DIST');
const gden = (x, a, b) => (x === 0 ? (a < 1 ? E.NUM : a === 1 ? 1 / b : 0) : Math.exp((a - 1) * Math.log(x / b) - x / b - gammaln(a)) / b);
def('GAMMA.DIST', 'nnnb', 'number, shape, scale, cumulative', 'The gamma distribution.', (x, a, b, c) => { good(x >= 0, a > 0, b > 0); return c ? gammaP(a, x / b) : gden(x, a, b); }); alias('GAMMADIST', 'GAMMA.DIST');
def('GAMMA.INV', 'nnn', 'probability, shape, scale', 'The inverse of GAMMA.DIST.', (p, a, b) => { good(p >= 0, p < 1, a > 0, b > 0); return p === 0 ? 0 : solve((x) => gammaP(a, x), p, 0, Infinity) * b; }); alias('GAMMAINV', 'GAMMA.INV');
const scaled = (x, a, b) => { good(b > a, x >= a, x <= b); return (x - a) / (b - a); };
def('BETA.DIST', 'nnnb/nn', 'number, alpha, beta, cumulative, [from], [to]', 'The beta distribution.', (x, a, b, c, l = 0, h = 1) => { good(a > 0, b > 0); const t = scaled(x, l, h); return c ? betaI(t, a, b) : Math.exp(gammaln(a + b) - gammaln(a) - gammaln(b)) * t ** (a - 1) * (1 - t) ** (b - 1) / (h - l); });
def('BETADIST', 'nnn/nn', 'number, alpha, beta, [from], [to]', 'The beta distribution.', (x, a, b, l = 0, h = 1) => { good(a > 0, b > 0); return betaI(scaled(x, l, h), a, b); });
def('BETA.INV', 'nnn/nn', 'probability, alpha, beta, [from], [to]', 'The inverse of BETA.DIST.', (p, a, b, l = 0, h = 1) => { good(p > 0, p <= 1, a > 0, b > 0, h > l); return l + (h - l) * (p === 1 ? 1 : solve((x) => betaI(x, a, b), p, 0, 1)); }); alias('BETAINV', 'BETA.INV');
const chi = (x, n) => gammaP(n / 2, x / 2), chiR = (x, n) => gammaP(n / 2, x / 2, true), deg = (n, most = 1e10) => good(n >= 1, n <= most);
def('CHISQ.DIST', 'nib', 'number, degrees of freedom, cumulative', 'The chi-squared distribution.', (x, n, c) => { good(x >= 0); deg(n); return c ? chi(x, n) : gden(x, n / 2, 2); }); def('CHISQ.DIST.RT', 'ni', 'number, degrees of freedom', 'The right tail of the chi-squared distribution.', (x, n) => { good(x >= 0); deg(n); return chiR(x, n); }); def('CHIDIST', 'ni', 'number, degrees of freedom', 'The right tail of the chi-squared distribution.', (x, n) => { good(x >= 0); deg(n); return chiR(x, n); });
def('CHISQ.INV', 'ni', 'probability, degrees of freedom', 'The inverse of CHISQ.DIST.', (p, n) => { good(p >= 0, p < 1); deg(n); return p === 0 ? 0 : solve((x) => chi(x, n), p, 0, Infinity); });
def('CHISQ.INV.RT', 'ni', 'probability, degrees of freedom', 'The inverse of CHISQ.DIST.RT.', (p, n) => { good(p > 0, p <= 1); deg(n); return p === 1 ? 0 : solve((x) => -chiR(x, n), -p, 0, Infinity); }); alias('CHIINV', 'CHISQ.INV.RT');
const tTail = (t, n) => { const x = n / (n + t * t); return t === 0 ? 0.5 : betaI(x, n / 2, 0.5) / 2; }, tCdf = (t, n) => (t > 0 ? 1 - tTail(t, n) : tTail(t, n));
def('T.DIST', 'nib', 't, degrees of freedom, cumulative', 'Student’s t-distribution.', (t, n, c) => { deg(n); return c ? tCdf(t, n) : Math.exp(gammaln((n + 1) / 2) - gammaln(n / 2)) / Math.sqrt(n * Math.PI) * (1 + t * t / n) ** (-(n + 1) / 2); });
def('T.DIST.RT', 'ni', 't, degrees of freedom', 'The right tail of Student’s t-distribution.', (t, n) => { deg(n); return t >= 0 ? tTail(t, n) : 1 - tTail(t, n); }); def('T.DIST.2T', 'ni', 't, degrees of freedom', 'Both tails of Student’s t-distribution.', (t, n) => { good(t >= 0); deg(n); return 2 * tTail(t, n); }); def('TDIST', 'nii', 't, degrees of freedom, tails', 'One or both tails of Student’s t-distribution.', (t, n, k) => { good(t >= 0, k === 1 || k === 2); deg(n); return k * tTail(t, n); });
const tInv2 = (p, n) => (p === 1 ? 0 : solve((t) => -2 * tTail(t, n), -p, 0, Infinity));
def('T.INV.2T', 'ni', 'probability, degrees of freedom', 'The inverse of T.DIST.2T.', (p, n) => { good(p > 0, p <= 1); deg(n); return tInv2(p, n); }); alias('TINV', 'T.INV.2T'); def('T.INV', 'ni', 'probability, degrees of freedom', 'The inverse of T.DIST.', (p, n) => { good(p > 0, p < 1); deg(n); return p === 0.5 ? 0 : p < 0.5 ? -tInv2(2 * p, n) : tInv2(2 * (1 - p), n); });
const fCdf = (x, a, b) => betaI(a * x / (a * x + b), a / 2, b / 2), fTail = (x, a, b) => betaI(b / (a * x + b), b / 2, a / 2);
def('F.DIST', 'niib', 'number, degrees of freedom 1, degrees of freedom 2, cumulative', 'The F distribution.', (x, a, b, c) => { good(x >= 0); deg(a); deg(b); return c ? fCdf(x, a, b) : x === 0 ? (a < 2 ? E.NUM : a === 2 ? 1 : 0) : Math.exp(gammaln((a + b) / 2) - gammaln(a / 2) - gammaln(b / 2) + a / 2 * Math.log(a / b) + (a / 2 - 1) * Math.log(x) - (a + b) / 2 * Math.log1p(a * x / b)); });
def('F.DIST.RT', 'nii', 'number, degrees of freedom 1, degrees of freedom 2', 'The right tail of the F distribution.', (x, a, b) => { good(x >= 0); deg(a); deg(b); return fTail(x, a, b); }); alias('FDIST', 'F.DIST.RT');
def('F.INV', 'nii', 'probability, degrees of freedom 1, degrees of freedom 2', 'The inverse of F.DIST.', (p, a, b) => { good(p >= 0, p < 1); deg(a); deg(b); return p === 0 ? 0 : solve((x) => fCdf(x, a, b), p, 0, Infinity); }); def('F.INV.RT', 'nii', 'probability, degrees of freedom 1, degrees of freedom 2', 'The inverse of F.DIST.RT.', (p, a, b) => { good(p > 0, p <= 1); deg(a); deg(b); return p === 1 ? 0 : solve((x) => -fTail(x, a, b), -p, 0, Infinity); }); alias('FINV', 'F.INV.RT');
const chance = (k, n, p) => (p === 0 ? +(k === 0) : p === 1 ? +(k === n) : Math.exp(gammaln(n + 1) - gammaln(k + 1) - gammaln(n - k + 1) + k * Math.log(p) + (n - k) * Math.log1p(-p)));
const binom = (k, n, p) => (n <= 1000 ? choose(n, k) * p ** k * (1 - p) ** (n - k) || chance(k, n, p) : chance(k, n, p)), binomC = (k, n, p) => (k >= n ? 1 : k < 0 ? 0 : 1 - betaI(p, k + 1, n - k));
def('BINOM.DIST', 'iinb', 'successes, trials, probability, cumulative', 'The binomial distribution.', (k, n, p, c) => { good(k >= 0, k <= n, p >= 0, p <= 1); return c ? binomC(k, n, p) : binom(k, n, p); }); alias('BINOMDIST', 'BINOM.DIST');
def('BINOM.DIST.RANGE', 'ini/i', 'trials, probability, from, [to]', 'The probability of a number of successes between two limits.', (n, p, a, b = a) => { good(n >= 0, p >= 0, p <= 1, a >= 0, a <= n, b >= a, b <= n); return a === b ? binom(a, n, p) : binomC(b, n, p) - binomC(a - 1, n, p); });
def('BINOM.INV', 'inn', 'trials, probability, limit', 'The smallest number of successes whose cumulative probability reaches a limit.', (n, p, a) => { good(n >= 0, n <= 1e7, p > 0, p < 1, a > 0, a < 1); let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (binomC(m, n, p) >= a) hi = m; else lo = m + 1; } return lo; }); alias('CRITBINOM', 'BINOM.INV');
def('NEGBINOM.DIST', 'iinb', 'failures, successes, probability, cumulative', 'The negative binomial distribution.', (f, s, p, c) => { good(f >= 0, s >= 1, p >= 0, p <= 1); return c ? betaI(p, s, f + 1) : choose(f + s - 1, s - 1) * p ** s * (1 - p) ** f; }); def('NEGBINOMDIST', 'iin', 'failures, successes, probability', 'The probability of a number of failures before a number of successes.', (f, s, p) => { good(f >= 0, s >= 1, p >= 0, p <= 1); return choose(f + s - 1, s - 1) * p ** s * (1 - p) ** f; });
def('POISSON.DIST', 'inb', 'events, mean, cumulative', 'The Poisson distribution.', (k, m, c) => { good(k >= 0, m >= 0); return m === 0 ? (c || k === 0 ? 1 : 0) : c ? gammaP(k + 1, m, true) : Math.exp(k * Math.log(m) - m - gammaln(k + 1)); }); alias('POISSON', 'POISSON.DIST');
const hyper = (k, n, K, N) => (k < Math.max(0, n + K - N) || k > Math.min(n, K) ? 0 : Math.exp(lnC(K, k) + lnC(N - K, n - k) - lnC(N, n))), lnC = (n, k) => gammaln(n + 1) - gammaln(k + 1) - gammaln(n - k + 1);
const hyp = (k, n, K, N) => { const a = choose(K, k) * choose(N - K, n - k) / choose(N, n); return isFinite(a) && k >= Math.max(0, n + K - N) && k <= Math.min(n, K) ? a : hyper(k, n, K, N); };
def('HYPGEOM.DIST', '!iiiib', 'successes, sample size, successes in population, population size, cumulative', 'The hypergeometric distribution, for draws without replacement.', (X, k, n, K, N, c) => { good(k >= 0, k <= n, n > 0, n <= N, K > 0, K <= N); if (!c) return hyp(k, n, K, N); X.book.spend(k); let s = 0; for (let i = 0; i <= k; i++) s += hyp(i, n, K, N); return s; }); def('HYPGEOMDIST', 'iiii', 'successes, sample size, successes in population, population size', 'The probability of a number of successes in draws without replacement.', (k, n, K, N) => { good(k >= 0, k <= n, n > 0, n <= N, K > 0, K <= N); return hyp(k, n, K, N); });
def('CONFIDENCE.NORM', 'nni', 'alpha, standard deviation, size', 'The margin of error for a mean, using the normal distribution.', (a, s, n) => { good(a > 0, a < 1, s > 0, n >= 1); return invPhi(1 - a / 2) * s / Math.sqrt(n); }); alias('CONFIDENCE', 'CONFIDENCE.NORM');
def('CONFIDENCE.T', 'nni', 'alpha, standard deviation, size', 'The margin of error for a mean, using Student’s t-distribution.', (a, s, n) => { good(a > 0, a < 1, s > 0, n >= 1); return n === 1 ? E.DIV : tInv2(a, n - 1) * s / Math.sqrt(n); });
def('Z.TEST', 'ln/n', 'numbers, mean, [standard deviation]', 'The one-tailed p-value of a z-test.', (a, m, s) => { if (!a.length) return E.NA; s ??= root(varS(a)); if (isErr(s)) return s; if (s === 0) return E.DIV; if (s < 0) return E.NUM; return 1 - phi((mean(a) - m) / (s / Math.sqrt(a.length))); }); alias('ZTEST', 'Z.TEST');
def('T.TEST', 'mmii', 'numbers, numbers, tails, kind', 'The p-value of a t-test. Use kind 1 for paired samples, 2 for equal variance or 3 for unequal variance.', (a, b, k, t) => {
  good(k === 1 || k === 2, t >= 1 && t <= 3);
  if (t === 1) { const [x, y] = pairs(a, b), d = x.map((v, i) => v - y[i]); if (d.length < 2) return E.DIV; const s = root(varS(d)); if (s === 0) return E.DIV; return k * tTail(Math.abs(mean(d) / (s / Math.sqrt(d.length))), d.length - 1); }
  const x = a.d.filter((v) => typeof v === 'number'), y = b.d.filter((v) => typeof v === 'number'), n = x.length, m = y.length; if (n < 2 || m < 2) return E.DIV;
  const p = varS(x), q = varS(y), diff = Math.abs(mean(x) - mean(y));
  if (t === 2) { const s = ((n - 1) * p + (m - 1) * q) / (n + m - 2); return s === 0 ? E.DIV : k * tTail(diff / Math.sqrt(s * (1 / n + 1 / m)), n + m - 2); }
  const u = p / n, v = q / m; return u + v === 0 ? E.DIV : k * tTail(diff / Math.sqrt(u + v), (u + v) ** 2 / (u * u / (n - 1) + v * v / (m - 1)));
}); alias('TTEST', 'T.TEST');
def('F.TEST', 'mm', 'numbers, numbers', 'The p-value of an F-test, comparing the variance of two samples.', (a, b) => { const x = a.d.filter((v) => typeof v === 'number'), y = b.d.filter((v) => typeof v === 'number'); if (x.length < 2 || y.length < 2) return E.DIV; const p = varS(x), q = varS(y); if (!p || !q) return E.DIV; const t = fTail(p / q, x.length - 1, y.length - 1); return 2 * Math.min(t, 1 - t); }); alias('FTEST', 'F.TEST');
def('CHISQ.TEST', 'mm', 'actual, expected', 'The p-value of a chi-squared test.', (a, b) => { if (a.h !== b.h || a.w !== b.w) return E.NA; numeric(a); numeric(b); if (a.d.length < 2) return E.NA; let s = 0; for (let i = 0; i < a.d.length; i++) { if (b.d[i] === 0) return E.DIV; s += (a.d[i] - b.d[i]) ** 2 / b.d[i]; } if (s < 0) return E.NUM; return chiR(s, a.h > 1 && a.w > 1 ? (a.h - 1) * (a.w - 1) : a.d.length - 1); }); alias('CHITEST', 'CHISQ.TEST');

// ---- engineering ------------------------------------------------------------------------------------------------------------------------

const BITS = { BIN: 2, OCT: 8, HEX: 16 }, HALF = { BIN: 512, OCT: 2 ** 29, HEX: 2 ** 39 };
const fromBase = (k, s) => { s = s.trim(); if (s.length > 10 || !{ BIN: /^[01]*$/, OCT: /^[0-7]*$/, HEX: /^[0-9a-f]*$/i }[k].test(s)) throw E.NUM; const n = s ? parseInt(s, BITS[k]) : 0; return n >= HALF[k] ? n - 2 * HALF[k] : n; };
const toBase = (k, n, w) => { n = Math.trunc(n); if (n < -HALF[k] || n >= HALF[k] || (w !== undefined && (w < 1 || w > 10))) throw E.NUM; const s = (n < 0 ? n + 2 * HALF[k] : n).toString(BITS[k]).toUpperCase(); if (n < 0) return s.padStart(10, k === 'HEX' ? 'F' : k === 'OCT' ? '7' : '1'); if (w !== undefined && s.length > w) throw E.NUM; return s.padStart(w || 0, '0'); };
const NAMES = { BIN: 'binary', OCT: 'octal', HEX: 'hexadecimal' };
for (const a of ['BIN', 'OCT', 'HEX']) {
  def(`${a}2DEC`, 't', 'number', `From ${NAMES[a]} to decimal.`, (s) => fromBase(a, s)); def(`DEC2${a}`, 'n/i', 'number, [length]', `From decimal to ${NAMES[a]}.`, (n, w) => toBase(a, n, w));
  for (const b of ['BIN', 'OCT', 'HEX']) if (a !== b) def(`${a}2${b}`, 't/i', 'number, [length]', `From ${NAMES[a]} to ${NAMES[b]}.`, (s, w) => toBase(b, fromBase(a, s), w));
}
const TOP = 2 ** 48, bits = (f) => (a, b) => { good(a >= 0, b >= 0, a < TOP, b < TOP, Number.isInteger(a), Number.isInteger(b)); return Number(f(BigInt(a), BigInt(b))); };
def('BITAND', 'nn', 'number, number', 'Bitwise AND.', bits((a, b) => a & b)); def('BITOR', 'nn', 'number, number', 'Bitwise OR.', bits((a, b) => a | b)); def('BITXOR', 'nn', 'number, number', 'Bitwise XOR.', bits((a, b) => a ^ b));
const moveBits = (a, n) => { good(a >= 0, a < TOP, Number.isInteger(a), Math.abs(n) <= 53); const v = n >= 0 ? a * 2 ** n : Math.floor(a / 2 ** -n); return v >= TOP ? E.NUM : v; };
def('BITLSHIFT', 'ni', 'number, places', 'Shifts the bits to the left.', moveBits); def('BITRSHIFT', 'ni', 'number, places', 'Shifts the bits to the right.', (a, n) => moveBits(a, -n));
def('DELTA', 'n/n', 'number, [number]', '1 if both numbers are equal, otherwise 0.', (a, b = 0) => +(a === b)); def('GESTEP', 'n/n', 'number, [step]', '1 if the number is at least the step, otherwise 0.', (a, b = 0) => +(a >= b));

// Bessel functions by their integrals, whose sums get exact very quickly for these.
const ring = (f, n = 400) => { let s = 0; for (let i = 0; i < n; i++) s += f((i + 0.5) * Math.PI / n); return s / n; };
const besselJ = (x, n) => ring((t) => Math.cos(n * t - x * Math.sin(t)), 400 + Math.ceil(Math.abs(x)));
const besselI = (x, n) => ring((t) => Math.exp(x * Math.cos(t)) * Math.cos(n * t), 400 + Math.ceil(Math.abs(x)));
const tail = (f, end) => { const n = 4000, h = end / n; let s = (f(0) + f(end)) / 2; for (let i = 1; i < n; i++) s += f(i * h); return s * h; };
const besselK = (x, n) => { const end = Math.asinh(800 / x) + 1; return tail((t) => Math.exp(-x * Math.cosh(t) + n * t) / 2 + Math.exp(-x * Math.cosh(t) - n * t) / 2, end); };
function besselY(x, n) {
  if (n > 1) { let a = besselY(x, 0), b = besselY(x, 1); for (let k = 1; k < n; k++) [a, b] = [b, 2 * k / x * b - a]; return b; }
  const m = 2000 + Math.ceil(x) * 4; let s = 0; // Simpson over the ring, which has ends that don't meet
  const f = (t) => Math.sin(x * Math.sin(t) - n * t); for (let i = 0; i <= m; i++) s += f(i * Math.PI / m) * (i === 0 || i === m ? 1 : i % 2 ? 4 : 2);
  const g = (t) => (Math.exp(n * t) + (n % 2 ? -1 : 1) * Math.exp(-n * t)) * Math.exp(-x * Math.sinh(t)), end = Math.asinh(750 / x), k = 20000; let r = 0;
  for (let i = 0; i <= k; i++) r += g(i * end / k) * (i === 0 || i === k ? 1 : i % 2 ? 4 : 2);
  return s / (3 * m) - r * end / k / 3 / Math.PI;
}
const bess = (f, low) => (x, n) => { good(n >= 0, n <= 1000, Math.abs(x) <= 1e5, low === undefined || x > low); return f(x, n); };
def('BESSELJ', 'ni', 'x, order', 'The Bessel function J.', bess(besselJ)); def('BESSELI', 'ni', 'x, order', 'The modified Bessel function I.', bess(besselI)); def('BESSELK', 'ni', 'x, order', 'The modified Bessel function K.', bess(besselK, 0)); def('BESSELY', 'ni', 'x, order', 'The Bessel function Y.', bess(besselY, 0));

// Complex numbers are texts such as 3+4i.
function readC(v) {
  if (typeof v === 'number') return { a: v, b: 0, u: '' };
  if (v === null) return { a: 0, b: 0, u: '' };
  if (typeof v !== 'string') throw E.VALUE;
  const s = v.replace(/ /g, ''), N = '(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
  let m;
  if ((m = new RegExp(`^([+-]?${N})$`).exec(s))) return { a: +m[1], b: 0, u: '' };
  if ((m = new RegExp(`^([+-]?${N})?([+-]?(?:${N})?)([ij])$`).exec(s)) && (m[1] === undefined || m[2] === '' ? true : /^[+-]/.test(m[2]))) {
    if (m[1] !== undefined && m[2] === '') return { a: 0, b: +m[1], u: m[3] };
    return { a: +(m[1] || 0), b: m[2] === '' || m[2] === '+' ? 1 : m[2] === '-' ? -1 : +m[2], u: m[3] };
  }
  throw E.NUM;
}
const num = (x) => Sheets.plain(fifteen(x));
function sayC(a, b, u) { a = fifteen(a); b = fifteen(b); if (!isFinite(a) || !isFinite(b)) return E.NUM; u ||= 'i'; if (b === 0) return num(a); const t = (Math.abs(b) === 1 ? (b < 0 ? '-' : '') : num(b)) + u; return a === 0 ? t : num(a) + (b > 0 ? '+' : '') + t; }
def('COMPLEX', 'nn/t', 'real, imaginary, [i or j]', 'A complex number.', (a, b, u = 'i') => (u !== 'i' && u !== 'j' ? E.VALUE : sayC(a, b, u)));
const im1 = (name, what, f) => def(name, 'v', 'complex number', what, (v) => { const z = readC(v), r = f(z); return Array.isArray(r) ? sayC(r[0], r[1], z.u) : r; });
const mul = (p, q) => ({ a: p.a * q.a - p.b * q.b, b: p.a * q.b + p.b * q.a }), div = (p, q) => { const d = q.a * q.a + q.b * q.b; if (!d) throw E.NUM; return { a: (p.a * q.a + p.b * q.b) / d, b: (p.b * q.a - p.a * q.b) / d }; };
const arg = (z) => (z.a === 0 && z.b === 0 ? E.DIV : Math.atan2(z.b, z.a)), ln = (z) => { const r = Math.hypot(z.a, z.b); if (!r) throw E.NUM; return { a: Math.log(r), b: Math.atan2(z.b, z.a) }; };
const cos = (z) => ({ a: Math.cos(z.a) * Math.cosh(z.b), b: -Math.sin(z.a) * Math.sinh(z.b) }), sin = (z) => ({ a: Math.sin(z.a) * Math.cosh(z.b), b: Math.cos(z.a) * Math.sinh(z.b) }), cosh = (z) => ({ a: Math.cosh(z.a) * Math.cos(z.b), b: Math.sinh(z.a) * Math.sin(z.b) }), sinh = (z) => ({ a: Math.sinh(z.a) * Math.cos(z.b), b: Math.cosh(z.a) * Math.sin(z.b) }), ONE = { a: 1, b: 0 }, l = (z) => [z.a, z.b];
im1('IMREAL', 'The real part of a complex number.', (z) => z.a); im1('IMAGINARY', 'The imaginary part of a complex number.', (z) => z.b); im1('IMABS', 'The absolute value of a complex number.', (z) => Math.hypot(z.a, z.b)); im1('IMARGUMENT', 'The angle of a complex number, in radians.', arg); im1('IMCONJUGATE', 'The complex conjugate.', (z) => [z.a, -z.b]);
im1('IMEXP', 'e raised to a complex power.', (z) => [Math.exp(z.a) * Math.cos(z.b), Math.exp(z.a) * Math.sin(z.b)]); im1('IMLN', 'The natural logarithm.', (z) => l(ln(z))); im1('IMLOG10', 'The logarithm to base 10.', (z) => l(ln(z)).map((x) => x / Math.LN10)); im1('IMLOG2', 'The logarithm to base 2.', (z) => l(ln(z)).map((x) => x / Math.LN2));
im1('IMSQRT', 'The square root.', (z) => { const r = Math.sqrt(Math.hypot(z.a, z.b)), t = Math.atan2(z.b, z.a) / 2; return [r * Math.cos(t), r * Math.sin(t)]; });
im1('IMSIN', 'The sine.', (z) => l(sin(z))); im1('IMCOS', 'The cosine.', (z) => l(cos(z))); im1('IMTAN', 'The tangent.', (z) => l(div(sin(z), cos(z)))); im1('IMCOT', 'The cotangent.', (z) => l(div(cos(z), sin(z)))); im1('IMSEC', 'The secant.', (z) => l(div(ONE, cos(z)))); im1('IMCSC', 'The cosecant.', (z) => l(div(ONE, sin(z))));
im1('IMSINH', 'The hyperbolic sine.', (z) => l(sinh(z))); im1('IMCOSH', 'The hyperbolic cosine.', (z) => l(cosh(z))); im1('IMSECH', 'The hyperbolic secant.', (z) => l(div(ONE, cosh(z)))); im1('IMCSCH', 'The hyperbolic cosecant.', (z) => l(div(ONE, sinh(z))));
def('IMPOWER', 'vn', 'complex number, power', 'Raises a complex number to a power.', (v, n) => { const z = readC(v), r = Math.hypot(z.a, z.b); if (!r) return n > 0 ? '0' : E.NUM; const p = r ** n, t = Math.atan2(z.b, z.a) * n; return sayC(p * Math.cos(t), p * Math.sin(t), z.u); });
def('IMSUB', 'vv', 'complex number, complex number', 'Subtracts two complex numbers.', (v, w) => { const p = readC(v), q = readC(w); return sayC(p.a - q.a, p.b - q.b, p.u || q.u); }); def('IMDIV', 'vv', 'complex number, complex number', 'Divides two complex numbers.', (v, w) => { const p = readC(v), q = readC(w), r = div(p, q); return sayC(r.a, r.b, p.u || q.u); });
const imAll = (name, what, f, s) => def(name, '(m)', 'complex number, …', what, (...a) => { let r = s, u = ''; for (const m of a) for (const v of m.d) { if (isErr(v)) return v; if (v === null) continue; const z = readC(v); u ||= z.u; r = f(r, z); } return sayC(r.a, r.b, u); });
imAll('IMSUM', 'Adds complex numbers.', (p, q) => ({ a: p.a + q.a, b: p.b + q.b }), { a: 0, b: 0 }); imAll('IMPRODUCT', 'Multiplies complex numbers.', mul, ONE);

// Units, as how many of the first one in each family they are.
const UNITS = {};
const family = (f, list) => { for (const [k, v] of Object.entries(list)) UNITS[k] = [f, v]; };
family('mass', { g: 1, sg: 14593.9029372064, lbm: 453.59237, u: 1.66053906660e-24, ozm: 28.349523125, grain: 0.06479891, cwt: 45359.237, shweight: 45359.237, uk_cwt: 50802.34544, lcwt: 50802.34544, hweight: 50802.34544, stone: 6350.29318, ton: 907184.74, uk_ton: 1016046.9088, LTON: 1016046.9088, brton: 1016046.9088 });
family('length', { m: 1, mi: 1609.344, Nmi: 1852, in: 0.0254, ft: 0.3048, yd: 0.9144, ang: 1e-10, ell: 1.143, ly: 9460730472580800, parsec: 30856775814913700, pc: 30856775814913700, Picapt: 0.0254 / 72, Pica: 0.0254 / 72, pica: 0.0254 / 6, survey_mi: 6336000 / 3937 });
family('time', { yr: 31557600, day: 86400, d: 86400, hr: 3600, mn: 60, min: 60, sec: 1, s: 1 });
family('pressure', { Pa: 1, p: 1, atm: 101325, at: 101325, mmHg: 133.322, psi: 6894.757293168361, Torr: 101325 / 760 });
family('force', { N: 1, dyn: 1e-5, dy: 1e-5, lbf: 4.4482216152605, pond: 0.00980665 });
family('energy', { J: 1, e: 1e-7, c: 4.184, cal: 4.1868, eV: 1.602176634e-19, ev: 1.602176634e-19, HPh: 2684519.537696172792, hh: 2684519.537696172792, Wh: 3600, wh: 3600, flb: 1.3558179483314004, BTU: 1055.05585262, btu: 1055.05585262 });
family('power', { W: 1, w: 1, HP: 745.69987158227022, h: 745.69987158227022, PS: 735.49875 }); family('magnetism', { T: 1, ga: 1e-4 });
family('volume', { l: 1, L: 1, lt: 1, tsp: 0.00492892159375, tspm: 0.005, tbs: 0.01478676478125, oz: 0.0295735295625, cup: 0.2365882365, pt: 0.473176473, us_pt: 0.473176473, uk_pt: 0.56826125, qt: 0.946352946, uk_qt: 1.1365225, gal: 3.785411784, uk_gal: 4.54609, ang3: 1e-27, 'ang^3': 1e-27, barrel: 158.987294928, bushel: 35.23907016688, ft3: 28.316846592, 'ft^3': 28.316846592, in3: 0.016387064, 'in^3': 0.016387064, m3: 1000, 'm^3': 1000, mi3: 4168181825440.579584, 'mi^3': 4168181825440.579584, yd3: 764.554857984, 'yd^3': 764.554857984, Nmi3: 6352182208000, 'Nmi^3': 6352182208000, MTON: 1132.67386368, GRT: 2831.6846592, regton: 2831.6846592 });
family('area', { m2: 1, 'm^2': 1, uk_acre: 4046.8564224, us_acre: 4046.872609874252, ang2: 1e-20, 'ang^2': 1e-20, ar: 100, ft2: 0.09290304, 'ft^2': 0.09290304, ha: 10000, in2: 0.00064516, 'in^2': 0.00064516, Morgen: 2500, mi2: 2589988.110336, 'mi^2': 2589988.110336, Nmi2: 3429904, 'Nmi^2': 3429904, yd2: 0.83612736, 'yd^2': 0.83612736 });
family('information', { bit: 1, byte: 8 }); family('speed', { 'm/s': 1, 'm/sec': 1, 'm/h': 1 / 3600, 'm/hr': 1 / 3600, mph: 0.44704, kn: 1852 / 3600, admkn: 0.514773333333333 });
family('temperature', { C: 1, cel: 1, F: 1, fah: 1, K: 1, kel: 1, Rank: 1, Reau: 1 });
const FIRST = { Y: 24, Z: 21, E: 18, P: 15, T: 12, G: 9, M: 6, k: 3, h: 2, e: 1, da: 1, d: -1, c: -2, m: -3, u: -6, n: -9, p: -12, f: -15, a: -18, z: -21, y: -24 }, BIN = { Yi: 80, Zi: 70, Ei: 60, Pi: 50, Ti: 40, Gi: 30, Mi: 20, ki: 10 };
const WITH = new Set(['g', 'u', 'm', 'ang', 'ly', 'parsec', 'pc', 'sec', 's', 'Pa', 'p', 'atm', 'at', 'mmHg', 'Torr', 'N', 'dyn', 'dy', 'pond', 'J', 'e', 'c', 'cal', 'eV', 'ev', 'Wh', 'wh', 'W', 'w', 'T', 'ga', 'K', 'kel', 'l', 'L', 'lt', 'm2', 'm^2', 'm3', 'm^3', 'ar', 'bit', 'byte', 'm/s', 'm/sec', 'm/h', 'm/hr', 'ang2', 'ang^2', 'ang3', 'ang^3']);
function unit(s) {
  if (Object.hasOwn(UNITS, s)) return { f: UNITS[s][0], k: UNITS[s][1], n: s };
  for (const [p, n] of [...Object.entries(BIN).map(([a, b]) => [a, 2 ** b]), ...Object.entries(FIRST).map(([a, b]) => [a, 10 ** b])]) { const u = s.slice(p.length); if (s.startsWith(p) && WITH.has(u) && (!Object.hasOwn(BIN, p) || UNITS[u][0] === 'information')) return { f: UNITS[u][0], k: UNITS[u][1] * n ** (/2$/.test(u) ? 2 : /3$/.test(u) ? 3 : 1), n: u, p: n }; }
  throw E.NA;
}
const kelvin = { C: [(x) => x + 273.15, (x) => x - 273.15], K: [(x) => x, (x) => x], F: [(x) => (x + 459.67) / 1.8, (x) => x * 1.8 - 459.67], Rank: [(x) => x / 1.8, (x) => x * 1.8], Reau: [(x) => x * 1.25 + 273.15, (x) => (x - 273.15) * 0.8] }; kelvin.cel = kelvin.C; kelvin.fah = kelvin.F; kelvin.kel = kelvin.K;
def('CONVERT', 'ntt', 'number, from, to', 'Converts between units, such as "mi" and "km".', (x, a, b) => { const p = unit(a), q = unit(b); if (p.f !== q.f) return E.NA; if (p.f === 'temperature') return a === b ? x : fifteen(kelvin[q.n][1](kelvin[p.n][0](x * (p.p || 1))) / (q.p || 1)); return p.k === q.k ? x : x * p.k / q.k; });

Object.assign(Sheets, { variance: varS });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
