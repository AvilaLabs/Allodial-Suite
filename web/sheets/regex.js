// Regular expressions of our own. The browser's can take forever on some patterns, and a file from somebody else could have such a
// one in it. This goes through the text once and follows every way to match side by side, so the time only grows with the text and the
// pattern. Look-arounds and references back to a group can't be done that way, and it says so. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./money.js') : globalThis.Sheets;
const { E, Arr, isErr, def, LONG, MOST } = Sheets;

class Wrong extends Error {}
const LIMIT = 6000; // steps of one pattern
const between = (a, b) => (c) => c >= a && c <= b;
const digit = between(48, 57), word = (c) => digit(c) || (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || (c > 127 && /[\p{L}\p{N}]/u.test(String.fromCodePoint(c))), space = (c) => c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || (c > 0x1fff && /\s/u.test(String.fromCodePoint(c)));
const not = (f) => (c) => !f(c), SETS = { d: digit, D: not(digit), w: word, W: not(word), s: space, S: not(space) }, PLAIN = { t: 9, n: 10, r: 13, f: 12, v: 11, 0: 0 };
const NAMED = { alpha: (c) => /\p{L}/u.test(String.fromCodePoint(c)), digit, alnum: (c) => word(c) && c !== 95, space, upper: (c) => /\p{Lu}/u.test(String.fromCodePoint(c)), lower: (c) => /\p{Ll}/u.test(String.fromCodePoint(c)), punct: (c) => /[\p{P}\p{S}]/u.test(String.fromCodePoint(c)) };
const fold = (c) => { const s = String.fromCodePoint(c), l = s.toLowerCase(); return l.length === s.length ? l.codePointAt(0) : c; }, raise = (c) => { const s = String.fromCodePoint(c), u = s.toUpperCase(); return u.length === s.length ? u.codePointAt(0) : c; };

/** The pattern as a tree. */
function read(text, any) {
  const s = Array.from(text), names = new Map(); let i = 0, groups = 0, deep = 0;
  const has = (c) => s[i] === c, num = () => { let t = ''; while (/\d/.test(s[i] || '')) t += s[i++]; return t; };
  const code = (n) => { const t = s.slice(i, i + n).join(''); if (t.length !== n || !/^[0-9a-f]+$/i.test(t)) throw new Wrong('There is a code in it that isn’t complete.'); i += n; return parseInt(t, 16); };
  const escape = (inside) => {
    const c = s[i++];
    if (c === undefined) throw new Wrong('It ends with \\, which needs something behind it.');
    if (SETS[c]) return { set: SETS[c] };
    if (c === 'p' || c === 'P') { const m = /^\{\^?[A-Za-z_=&]+\}|^[A-Z]/.exec(s.slice(i, i + 40).join('')); let re; try { re = new RegExp(`\\${c}${m[0].length === 1 ? `{${m[0]}}` : m[0]}`, 'u'); } catch { throw new Wrong(`\\${c} needs a kind of letter, such as \\p{L}.`); } i += Array.from(m[0]).length; return { set: (x) => re.test(String.fromCodePoint(x)) }; }
    if (c === 'x') { if (has('{')) { i++; const t = []; while (i < s.length && !has('}')) t.push(s[i++]); i++; const n = parseInt(t.join(''), 16); if (!(n >= 0 && n < 0x110000)) throw new Wrong('There is a code in it that isn’t complete.'); return { c: n }; } return { c: code(2) }; }
    if (c === 'u') return { c: code(4) };
    if (c in PLAIN) return { c: PLAIN[c] };
    if (!inside && (c === 'b' || c === 'B')) return { at: c };
    if (inside && c === 'b') return { c: 8 };
    if (c === 'A') return { at: '^', whole: true };
    if (c === 'z' || c === 'Z') return { at: '$', whole: true };
    if (/[1-9k]/.test(c)) throw new Wrong('It refers back to a group, which isn’t possible here.');
    if (/[A-Za-z]/.test(c)) throw new Wrong(`\\${c} means nothing here.`);
    return { c: c.codePointAt(0) };
  };
  const list = (flags) => { // after [
    const no = has('^') && !!++i, tests = []; let first = true;
    for (;;) {
      if (i >= s.length) throw new Wrong('A [ has no ].');
      if (has(']') && !first) { i++; break; }
      first = false;
      if (has('[') && s[i + 1] === ':') { const e = s.indexOf(':', i + 2), n = s.slice(i + 2, e).join(''); if (NAMED[n] && s[e + 1] === ']') { tests.push(NAMED[n]); i = e + 2; continue; } }
      let a = has('\\') ? (i++, escape(true)) : { c: s[i++].codePointAt(0) };
      if (a.set) { tests.push(a.set); continue; }
      if (has('-') && s[i + 1] !== undefined && s[i + 1] !== ']') { i++; const b = has('\\') ? (i++, escape(true)) : { c: s[i++].codePointAt(0) }; if (b.set || b.c < a.c) throw new Wrong('A range in [ ] goes backwards.'); tests.push(between(a.c, b.c)); } else tests.push(((x) => (c) => c === x)(a.c));
    }
    const f = (c) => tests.some((t) => t(c)), g = flags.i ? (c) => f(c) || f(fold(c)) || f(raise(c)) : f;
    return { t: 'one', f: no ? not(g) : g };
  };
  const one = (c, flags) => { if (!flags.i) return { t: 'one', f: (x) => x === c }; const l = fold(c); return { t: 'one', f: (x) => x === c || fold(x) === l }; };
  const alternatives = (flags) => {
    if (++deep > 200) throw new Wrong('It has too many brackets inside of each other.');
    const all = [[]];
    while (i < s.length && !has(')')) {
      const c = s[i++]; let x;
      if (c === '|') { all.push([]); continue; }
      if (c === '(') {
        if (has('?')) {
          i++;
          const m = /^([ims]*)(?:-([ims]+))?([:)])/.exec(s.slice(i, i + 12).join(''));
          if (m) { const f = { ...flags }; for (const k of m[1]) f[k] = true; for (const k of m[2] || '') f[k] = false; i += m[0].length; if (m[3] === ')') { flags = f; continue; } x = alternatives(f); } else {
            const g = /^P?<([A-Za-z_]\w*)>/.exec(s.slice(i, i + 60).join(''));
            if (!g) throw new Wrong('It looks ahead or behind with (?, which isn’t possible here.');
            i += g[0].length; const n = ++groups; names.set(g[1], n); x = { t: 'group', n, a: alternatives(flags) };
          }
        } else { const n = ++groups; x = { t: 'group', n, a: alternatives(flags) }; }
        if (!has(')')) throw new Wrong('A ( has no ).');
        i++;
      } else if (c === '[') x = list(flags);
      else if (c === '.') x = { t: 'one', f: flags.s ? () => true : (k) => k !== 10 };
      else if (c === '^' || c === '$') x = { t: 'at', k: c, m: !!flags.m };
      else if (c === '\\') { const e = escape(false); x = e.set ? { t: 'one', f: e.set } : e.at ? { t: 'at', k: e.at, m: false } : one(e.c, flags); } else if (c === '*' || c === '+' || c === '?') throw new Wrong(`There is nothing in front of ${c} that could be repeated.`);
      else x = one(c.codePointAt(0), flags);
      for (;;) {
        let lo, hi; const back = i;
        if (has('*')) { lo = 0; hi = Infinity; i++; } else if (has('+')) { lo = 1; hi = Infinity; i++; } else if (has('?')) { lo = 0; hi = 1; i++; } else if (has('{') && /\d/.test(s[i + 1] || '')) { i++; lo = +num(); hi = lo; if (has(',')) { i++; const t = num(); hi = t ? +t : Infinity; } if (!has('}')) { i = back; break; } i++; if (hi < lo || lo > 1000 || (hi !== Infinity && hi > 1000)) throw new Wrong('The numbers in { } go backwards or are above 1000.'); } else break;
        const lazy = has('?') && !!++i; if (!lazy && has('+')) throw new Wrong('++ and *+ aren’t possible here.');
        x = { t: 'many', a: x, lo, hi, lazy };
      }
      all[all.length - 1].push(x);
    }
    deep--;
    return all.length === 1 ? { t: 'all', l: all[0] } : { t: 'or', l: all.map((l) => ({ t: 'all', l })) };
  };
  const tree = alternatives({ i: any });
  if (i < s.length) throw new Wrong('A ) has no (.');
  return { tree, groups, names };
}
/** Steps for a tree: 1 a letter, 2 one of two ways, 3 go on elsewhere, 4 remember the place, 5 only at some place, 0 done. */
function steps(tree) {
  const out = [];
  const add = (x) => { if (out.length >= LIMIT) throw new Wrong('It is too long.'); return out.push(x) - 1; };
  const go = (x) => {
    if (x.t === 'one') add([1, x.f]);
    else if (x.t === 'at') add([5, x.k, x.m]);
    else if (x.t === 'all') x.l.forEach(go);
    else if (x.t === 'group') { add([4, x.n * 2]); go(x.a); add([4, x.n * 2 + 1]); } else if (x.t === 'or') { const ends = []; x.l.forEach((a, i) => { if (i === x.l.length - 1) { go(a); return; } const k = add([2, 0, 0]); out[k][1] = out.length; go(a); ends.push(add([3, 0])); out[k][2] = out.length; }); for (const e of ends) out[e][1] = out.length; } else {
      for (let i = 0; i < x.lo; i++) go(x.a);
      const two = (k, a, b) => { out[k][1] = x.lazy ? b : a; out[k][2] = x.lazy ? a : b; };
      if (x.hi === Infinity) { const k = add([2, 0, 0]); go(x.a); add([3, k]); two(k, k + 1, out.length); } else { const l = []; for (let i = x.lo; i < x.hi; i++) { l.push(add([2, 0, 0])); go(x.a); } for (const k of l) two(k, k + 1, out.length); }
    }
  };
  go(tree); add([0]);
  return out;
}
const known = new Map();
/** A pattern that is ready: { find(text, from), groups, names }. Throws an error that says what is wrong with it. */
function regex(text, any = false) {
  const key = (any ? 'i' : '-') + text;
  let r = known.get(key);
  if (r) return r;
  if (text.length > 2000) throw new Wrong('It is too long.');
  const { tree, groups, names } = read(text, any), P = steps(tree), N = P.length;
  const seen = new Int32Array(N); let mark = 0;
  /** The first match from `from` on, as the places where it and its groups begin and end, or null. */
  const find = (s, from = 0) => {
    let now = [], next = [], best = null;
    const wordAt = (i) => i >= 0 && i < s.length && word(s.charCodeAt(i));
    const follow = (list, pc, i, caps) => { // every step that doesn't need a letter, the preferred way first
      const stack = [[pc, caps]];
      while (stack.length) {
        const [p, c] = stack.pop();
        if (seen[p] === mark) continue;
        seen[p] = mark;
        const x = P[p];
        if (x[0] === 2) stack.push([x[2], c], [x[1], c]);
        else if (x[0] === 3) stack.push([x[1], c]);
        else if (x[0] === 4) { const d = c.slice(); d[x[1]] = i; stack.push([p + 1, d]); } else if (x[0] === 5) { const k = x[1]; if (k === '^' ? i === 0 || (x[2] && s[i - 1] === '\n') : k === '$' ? i === s.length || (x[2] && s[i] === '\n') : (wordAt(i - 1) !== wordAt(i)) === (k === 'b')) stack.push([p + 1, c]); } else list.push([p, c]);
      }
    };
    for (let i = from; ; ) {
      if (!best) { if (now.length === 0) mark++; follow(now, 0, i, [i]); }
      if (!now.length && (best || i >= s.length)) break;
      const c = i < s.length ? s.codePointAt(i) : -1, j = i + (c > 0xffff ? 2 : 1);
      mark++; next = [];
      for (const [p, caps] of now) {
        const x = P[p];
        if (x[0] === 0) { best = caps.slice(); best[1] = i; break; } // the ways after this one are worth less
        if (c >= 0 && x[1](c)) follow(next, p + 1, j, caps);
      }
      now = next;
      if (c < 0) break;
      i = j;
    }
    if (best) for (let k = 0; k < (groups + 1) * 2; k++) best[k] ??= -1;
    return best;
  };
  const all = (s, most = Infinity) => { const out = []; for (let i = 0; i <= s.length && out.length < most;) { const m = find(s, i); if (!m) break; out.push(m); i = m[1] > m[0] ? m[1] : m[1] + ((s.codePointAt(m[1]) ?? 0) > 0xffff ? 2 : 1); } return out; };
  /** What a replacement means for one match. $1 is the first group, $0 all of it and $$ a dollar sign. */
  const filled = (s, m, by) => by.replace(/\$(?:(\$)|(\d{1,2})|\{(\w+)\})/g, (t, d, a, b) => { if (d) return '$'; const n = a !== undefined ? +a : /^\d+$/.test(b) ? +b : names.get(b); if (n === undefined || n > groups) throw new Wrong(`There is no group ${a ?? b} for the replacement.`); return m[n * 2] < 0 ? '' : s.slice(m[n * 2], m[n * 2 + 1]); });
  const replace = (s, by, which = 0) => { const l = all(s), n = which < 0 ? l.length + which : which - 1; let out = '', at = 0; l.forEach((m, k) => { if (which && k !== n) return; out += s.slice(at, m[0]) + filled(s, m, by); at = m[1]; }); return out + s.slice(at); };
  if (known.size > 300) known.clear();
  known.set(key, (r = { find, all, replace, groups, names, test: (s) => find(s) !== null }));
  return r;
}

const cost = (X, s, p) => X.book.spend((s.length + 1) * (p.length + 1) >> 3);
const guard = (f) => { try { return f(); } catch (e) { if (e instanceof Wrong) return E.VALUE; throw e; } };
def('REGEXTEST', '!tt/i', 'text, pattern, [1 to ignore capitals]', 'TRUE if the text matches a pattern, such as "[0-9]+".', (X, s, p, any = 0) => { cost(X, s, p); return guard(() => regex(p, any === 1).test(s)); });
def('REGEXEXTRACT', '!tt/ii', 'text, pattern, [1 for all, 2 for the groups], [1 to ignore capitals]', 'The part of a text that matches a pattern.', (X, s, p, mode = 0, any = 0) => {
  if (mode < 0 || mode > 2) return E.VALUE;
  cost(X, s, p);
  return guard(() => {
    const r = regex(p, any === 1), l = r.all(s, mode === 1 ? MOST : 1);
    if (!l.length) return E.NA;
    if (mode === 2) return r.groups ? new Arr(1, r.groups, Array.from({ length: r.groups }, (_, i) => (l[0][i * 2 + 2] < 0 ? '' : s.slice(l[0][i * 2 + 2], l[0][i * 2 + 3])))) : E.NA;
    return mode === 1 ? new Arr(l.length, 1, l.map((m) => s.slice(m[0], m[1]))) : s.slice(l[0][0], l[0][1]);
  });
});
def('REGEXREPLACE', '!ttt/ii', 'text, pattern, replacement, [occurrence, 0 for all], [1 to ignore capitals]', 'Replaces the text that matches a pattern. Use $1 for the first group.', (X, s, p, by, which = 0, any = 0) => { cost(X, s, p); return guard(() => { const t = regex(p, any === 1).replace(s, by, which); return t.length > LONG ? E.VALUE : t; }); });

Object.assign(Sheets, { regex, WrongPattern: Wrong });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
