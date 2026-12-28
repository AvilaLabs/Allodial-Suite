// Cuts text into words for the search, in the page and in the worker that reads mails. Both have to do it the same way.
'use strict';

const wordsOf = (() => {
  const EAST = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  /** Small letters without accents. Text without spaces between words is cut into pairs of signs. */
  return function wordsOf(text, limit = 4000) {
    const out = new Set(), plain = text.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase();
    for (const [w] of plain.matchAll(/[\p{L}\p{N}]+/gu)) {
      if (out.size >= limit) break;
      if (EAST.test(w)) {
        const c = [...w];
        if (c.length === 1) out.add(w);
        for (let i = 0; i + 1 < c.length && out.size < limit; i++) out.add(c[i] + c[i + 1]);
      } else if (w.length <= 24 || (w.length <= 60 && !/\d/.test(w))) out.add(w); // longer ones with numbers are codes in links
    }
    return [...out];
  };
})();
if (typeof module !== 'undefined') module.exports = wordsOf;
