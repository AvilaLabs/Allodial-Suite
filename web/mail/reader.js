// Reads mails, which come from strangers. This worker can't connect to anything and never sees a login. If one mail keeps it busy for
// too long the page stops it and starts another.
'use strict';
importScripts('engine.js', 'words.js');

const { call, json, piece } = Engine;
const b64 = (b) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''); };
const pack = async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
const empty = (n) => { for (let i = 0; i + 1 < n.length; i++) if (n[i] === 10 && (n[i + 1] === 10 || (n[i + 1] === 13 && n[i + 2] === 10))) return i + 1; return n.length; };
const clip = (s, n) => (s.length > n ? s.slice(0, n) : s);

/** The name of a mail comes from its top and its length, so every computer gives it the same. */
const nameOf = (raw, size, gmid) => (gmid ? `g${gmid}` : b64(call('digest', raw.subarray(0, empty(raw)), text(`\n${size}`)).subarray(0, 12)));

const DO = {
  /** The mails as they are stored: the packed letter, what the list shows, and the words for the search. */
  async take({ mails }) {
    const out = [];
    for (let { raw, size, parts, gmid } of mails) {
      const key = nameOf(raw, size, gmid);
      if (parts) raw = call('trim', raw);
      const l = json('look', raw), files = parts ? parts.filter((p) => p[6]).map(([path, kind, name, n, encoding, id]) => ({ path, kind, name, size: encoding === 'base64' ? Math.floor(n / 78 * 57) : n, id, encoding })) : l.files;
      const people = (k) => l[k].slice(0, 200).map(([n, a]) => (n && n !== a ? [clip(a, 254), clip(n, 200)] : [clip(a, 254)]));
      const about = { f: people('from').slice(0, 5), t: people('to'), s: clip(l.subject, 500), p: clip(l.words.replace(/\s+/g, ' ').trim(), 160), i: clip(l.id, 500), n: size };
      const set = (k, v) => { if (v && (!Array.isArray(v) || v.length)) about[k] = v; };
      set('c', people('cc')); set('y', people('reply-to').slice(0, 3)); set('b', people('bcc'));
      about.d = l.date ?? 0;
      set('r', [...new Set([...l.before, ...l.answers])].slice(-30).map((x) => clip(x, 500)));
      set('a', files.filter((f) => f.file !== false && !f.id).length); set('k', l.shown.some((p) => p.kind === 'text/calendar') || files.some((f) => f.kind === 'text/calendar' || /\.ics$/i.test(f.name)) ? 1 : 0);
      set('l', l.list ? 1 : 0);
      if (/\bdmarc\s*=\s*fail\b/i.test(l.checked)) about.x = 1;
      const words = wordsOf([l.subject, ...['from', 'to', 'cc'].flatMap((k) => l[k].flat()), ...files.map((f) => f.name), l.words].join('\n'));
      out.push({ key, about, words, letter: await pack(raw), ...(parts ? { parts: files } : {}) });
    }
    return out;
  },
  names: ({ mails }) => mails.map(({ raw, size, gmid }) => nameOf(raw, size, gmid)),
  look: ({ raw }) => json('look', raw),
  show: ({ raw }) => json('show', raw),
  part: ({ raw, path }) => call('part', piece(path), piece(raw)),
  clean: ({ html }) => json('clean', text(html)),
  /** Pairs of a word and what belongs to it, which may be bytes. */
  write: ({ fields }) => call('write', ...fields.flatMap(([k, v]) => [piece(k), piece(Array.isArray(v) ? join(...v.map(piece)) : v)])),
};

let ready, go;
ready = new Promise((r) => (go = r));
self.onmessage = async ({ data: { n, ask, module, ...m } }) => {
  if (module) return void Engine.start(module).then(go);
  try { await ready; postMessage({ n, ok: await DO[ask](m) }); } catch (e) { postMessage({ n, why: e instanceof Trouble ? e.message : 'This email can’t be opened.', kind: Engine.broken != null ? 'broken' : 'no', at: String(Engine.broken ?? e.stack).slice(0, 600) }); }
};
