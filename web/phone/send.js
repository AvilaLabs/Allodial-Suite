// In the app for phones the page's requests are answered inside of the app, and Android doesn't let it see the body of one. So
// the bytes go along in a header. This is for the workers that ask the program for something, and is loaded nowhere else.
'use strict';

(() => {
  const STEP = 0x8000, letters = (b) => {
    if (b.toBase64) return b.toBase64();
    let s = '';
    for (let i = 0; i < b.length; i += STEP) s += String.fromCharCode.apply(null, b.subarray(i, i + STEP));
    return btoa(s);
  };
  const HEAD = 'X-Body', STATUS = [200, 400, 404, 409, 500, 401, 403, 421, 503, 507], ask = self.fetch.bind(self);
  /** The answer may come much later than its beginning, so how it went is its first byte. */
  self.fetch = async (to, o) => {
    if (o?.method !== 'POST') return ask(to, o);
    const r = await ask(to, { method: 'POST', headers: { [HEAD]: letters(o.body) } }), b = new Uint8Array(await r.arrayBuffer());
    if (!b.length) throw new TypeError('The app didn’t respond.');
    return new Response(b.subarray(1), { status: STATUS[b[0]] ?? 500 });
  };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (b) {
    this.setRequestHeader(HEAD, letters(b));
    this.setRequestHeader('X-Waits', '1'); // and this one wants the status of HTTP
    send.call(this);
  };
})();
