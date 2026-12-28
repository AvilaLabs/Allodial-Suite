// The part that talks to the host. It runs once for all the windows of a browser, holds the engine, and is
// the only thing here that can connect to anything.
'use strict';

const EVERY = 1000; // between two blocks. The same when nobody looks, since the host could tell otherwise
const PIECE = 1024 * 1024 - 20;
const ASK = { open: 0, round: 1, beat: 2, writes: 3, view: 4, begin: 5, part: 6, forget: 7, change: 8, count: 9, want: 10, unseal: 11, next: 12, remove: 13, key: 14, newWords: 15, askApp: 16, roots: 17, keep: 18, goOn: 19, join: 20, joined: 21, letIn: 22, door: 23, stopJoining: 24 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (s) => new TextEncoder().encode(s), words = (b) => new TextDecoder().decode(b);
const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

// ---- the engine -----------------------------------------------------------------------------------------

let engine = null, answer = new Uint8Array();
const memory = (at, n) => new Uint8Array(engine.memory.buffer, at, n);
const page = {
  // The engine waits for the answer. That is fine in a worker, since the windows go on by themselves.
  carry(at, n) {
    const x = new XMLHttpRequest();
    try {
      x.open('POST', '/', false);
      x.responseType = 'arraybuffer';
      x.timeout = 20e3;
      x.send(memory(at, n).slice());
    } catch { return 0; }
    if (!x.status || !x.response) return 0;
    answer = new Uint8Array(x.response);
    return x.status === 200 ? 1 : 2;
  },
  answered: () => answer.length,
  take: (at) => { memory(at, answer.length).set(answer); answer = new Uint8Array(); },
  random(at, n) { for (let i = 0; i < n; i += 65536) crypto.getRandomValues(memory(at + i, Math.min(65536, n - i))); },
  clock: () => Math.floor(Date.now() / 1000),
  complain: (at, n) => { broken = words(memory(at, n)); console.error(broken); },
};
let broken = null;

/** Bytes for the engine, the way it reads them. */
class Bytes {
  list = [];
  raw(b) { this.list.push(b); return this; }
  byte(n) { return this.raw(Uint8Array.of(n)); }
  num(n) {
    const b = [];
    for (; n >= 128; n = Math.floor(n / 128)) b.push(n % 128 + 128);
    return this.raw(Uint8Array.from([...b, n]));
  }
  bytes(b) { return this.num(b.length).raw(b); }
}

class Refused extends Error { constructor(why, later) { super(why); this.later = later; } }

function call(what, input = new Bytes()) {
  if (broken) throw new Refused('Something went wrong in Drive itself. Close all its windows and open it again.');
  const n = input.list.reduce((s, b) => s + b.length, 0), at = engine.room(n);
  let to = at;
  for (const b of input.list) { memory(to, b.length).set(b); to += b.length; }
  let how;
  try { how = engine.call(ASK[what], at, n); } catch (e) { broken ??= String(e); return call(what); }
  const out = memory(engine.out(), engine.out_len()).slice();
  if (how) throw new Refused(words(out), how === 2);
  return out;
}
const told = (what, input) => JSON.parse(words(call(what, input)));

// ---- its notes, in the storage of the browser --------------------------------------------------------------

let db = null;
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.oncomplete = () => ok(); r.onerror = r.onabort = () => no(r.error); });

async function openNotes(name) {
  const r = indexedDB.open('drive-' + name, 2);
  // The first kind had the key in it, for everybody to read.
  r.onupgradeneeded = () => { for (const s of ['entries', 'small']) { if (r.result.objectStoreNames.contains(s)) r.result.deleteObjectStore(s); r.result.createObjectStore(s); } };
  db = await done(r);
  db.where = 'drive-' + name;
  const t = db.transaction(['entries', 'small']), all = (s) => done(t.objectStore(s).getAll()), keys = (s) => done(t.objectStore(s).getAllKeys());
  const [entries, small, names] = await Promise.all([all('entries'), all('small'), keys('small')]);
  const b = new Bytes().num(entries.length);
  entries.forEach((e) => b.bytes(e));
  names.forEach((n, i) => b.bytes(text(n)).bytes(small[i]));
  return b;
}

function* writes(b) {
  let i = 0;
  const num = () => { let n = 0, m = 1; for (;;) { const c = b[i++]; n += (c & 127) * m; if (c < 128) return n; m *= 128; } };
  const bytes = () => { const n = num(); i += n; return b.slice(i - n, i); };
  while (i < b.length) { const kind = b[i++]; yield [kind, words(bytes()), bytes()]; }
}

/** Nothing is said to the host before it is written down here. Otherwise a browser that is closed at the wrong
 *  moment would find things in its row that it knows nothing about. */
let writing = Promise.resolve(), dirty = 0;
function keep() {
  return (writing = writing.catch(() => {}).then(async () => {
    for (let b; (b = call('writes')).length; ) {
      const t = db.transaction(['entries', 'small'], 'readwrite', { durability: 'strict' });
      for (const [kind, place, body] of writes(b)) {
        if (kind === 0) t.objectStore('entries').put(body, +place);
        else if (kind === 1) t.objectStore('entries').delete(IDBKeyRange.lowerBound(+place));
        else t.objectStore('small').put(body, place);
      }
      await done(t);
    }
  }));
}

// ---- the windows ---------------------------------------------------------------------------------------------

const windows = new Set(); // the port of each
const all = (m) => windows.forEach((p) => p.postMessage(m));
let lock = null, view = null, state = { online: true, safe: true, notes: [] }, how = null; // `how` says where the key came from

/** Tells the windows how things are, at once if that was quiet for a while. With many files it takes longer, and
 *  then it happens less often, so it never takes more than a part of the time. */
let looking = 0, next = 0;
function look() {
  looking ||= setTimeout(() => {
    looking = 0;
    const t = performance.now();
    view = told('view');
    all({ view });
    next = performance.now() + (performance.now() - t) * 6 + 30;
  }, Math.max(0, next - performance.now()));
}
function say(next) {
  next = { how, kept: !!lock?.length, ...next };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  all({ state });
}

function connect(port) {
  windows.add(port);
  port.made = new Map();
  port.onmessage = ({ data: m }) => {
    if (m.hello) windows.add(port);
    else if (m.bye) windows.delete(port);
    else if (m.job) work(port, m);
    else if (m.get) fetchFile(port, m);
    else if (m.next) nextKey(port, m.next);
    else if (m.remove) removeForGood(port, m);
    else if (m.do) doKey(port, m);
    else if (m.leave) leave();
  };
  if (view) port.postMessage({ view });
  port.postMessage({ state });
}
// The desktop app has one window, and a worker that belongs to it.
if ('onconnect' in self) self.onconnect = (e) => connect(e.ports[0]);
else connect(self);

// ---- changes ---------------------------------------------------------------------------------------------------

/** A few at a time. */
function few(n) {
  const wait = [];
  return async (f) => {
    if (n) n--; else await new Promise((r) => wait.push(r));
    try { return await f(); } finally { wait.length ? wait.shift()() : n++; }
  };
}
const uploads = few(3), downloads = few(4);

async function post(b) {
  const r = await fetch('/', { method: 'POST', body: b });
  const a = new Uint8Array(await r.arrayBuffer());
  if (!r.ok) throw new Refused(`The host says: ${words(a.slice(0, 200))}`);
  return a;
}
/** Goes on trying for as long as there is no connection. */
async function patiently(f) {
  for (;;) {
    try { return await f(); } catch (e) { if (e instanceof Refused && !e.later) throw e; }
    await sleep(2000);
  }
}

/** `soon` says that this is probably replaced again in a moment. */
async function send(blob, progress, soon) {
  const n = +words(call('begin', new Bytes().byte(soon ? 1 : 0)));
  try {
    for (let at = 0; at < blob.size; at += PIECE) {
      const part = new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer().catch(() => { throw new Refused('The file on your computer was moved or changed while it was on its way. Add it again.'); }));
      const piece = call('part', new Bytes().num(n).raw(part));
      const [stored] = await patiently(() => post(piece));
      if (stored !== 1) throw new Refused('The host has something else under the name of a piece.');
      progress(Math.min(1, (at + PIECE) / blob.size));
    }
    return n;
  } catch (e) { call('forget', new Bytes().num(n)); throw e; }
}

const last = new Map(); // the last job of each file, since they have to happen in order
function work(port, { job, changes }) {
  const files = changes.map((c) => c.file);
  const before = [...files, ...changes.map((c) => c.place?.[0])].map((f) => last.get(f)).filter(Boolean);
  const p = Promise.allSettled(before).then(() => doIt(port, job, changes)).catch((e) => {
    port.postMessage({ failed: job, files, why: e.message });
  }).finally(() => { for (const f of files) if (last.get(f) === p) last.delete(f); });
  files.forEach((f) => last.set(f, p));
}

async function doIt(port, job, changes) {
  const sent = [];
  try {
    for (const c of changes) if (c.content?.[0] === 'blob')
      sent.push(c.sent = await uploads(() => send(c.content[1], (p) => port.postMessage({ moving: c.file, p }), c.goesOn)));
    const made = await patiently(() => {
      const b = new Bytes();
      for (const { file, place, content, base, side, sent, goesOn } of changes) {
        b.raw(unhex(file));
        if (!place) b.byte(0); else if (!place[0]) b.byte(1).bytes(text(place[1])); else b.byte(2).raw(unhex(place[0])).bytes(text(place[1]));
        if (!content) b.byte(0);
        else if (content[0] === 'folder') b.byte(1);
        else if (content[0] === 'deleted') b.byte(2);
        else if (content[0] === 'blob') b.byte(3).num(sent).num(Math.floor((content[2] || Date.now()) / 1000));
        else b.byte(4).raw(unhex(content[1])).raw(unhex(content[2]));
        // A window that writes again before it heard back goes on from what it wrote before.
        const from = base === 'mine' ? port.made.get(file) : base;
        if (from && side) b.byte(2).raw(unhex(from)).raw(unhex(side)); else if (from) b.byte(1).raw(unhex(from)); else b.byte(0);
        b.byte(goesOn ? 1 : 0);
      }
      dirty++;
      return told('change', b);
    });
    await keep();
    for (const [f, v] of Object.entries(made)) port.made.set(f, v);
    port.postMessage({ done: job, files: changes.map((c) => c.file), made });
    look();
  } finally { for (const n of sent) call('forget', new Bytes().num(n)); }
}

async function fetchFile(port, { get, file, version }) {
  try {
    const blob = await downloads(async () => {
      const which = () => new Bytes().raw(unhex(file)).raw(unhex(version)), n = +words(call('count', which())), parts = [];
      for (let i = 0; i < n; i++) {
        const want = call('want', which().num(i));
        const got = await post(want).catch((e) => { throw e instanceof Refused ? e : new Refused('No connection. It opens once there is one.', true); });
        parts.push(new Blob([call('unseal', which().num(i).raw(got))]));
        if (n > 4) port.postMessage({ getting: get, p: (i + 1) / n });
      }
      return new Blob(parts);
    });
    port.postMessage({ got: get, blob });
  } catch (e) { port.postMessage({ got: get, why: e.message, later: !!e.later }); }
}

/** Lets go of all that isn't in use in these files, or takes that back. What was asked for before comes first. */
async function removeForGood(port, { remove, files, gone }) {
  try {
    await Promise.allSettled(files.map((f) => last.get(f)).filter(Boolean));
    const b = new Bytes().byte(gone ? 1 : 0);
    for (const f of files) b.raw(unhex(f));
    const n = told('remove', b);
    dirty++;
    await keep();
    view = told('view');
    port.postMessage({ view });
    port.postMessage({ removed: remove, n });
    look();
  } catch (e) { port.postMessage({ unremoved: remove, why: e.message }); }
}

/** After a computer was stolen, or after another one said so. */
async function nextKey(port, { to, only }) {
  try {
    const n = told('next', to == null ? new Bytes().byte(0) : new Bytes().byte(only ? 2 : 1).num(Math.floor(to / 1000)));
    dirty++;
    await keep();
    say({ ...state, over: false, safe: false, notes: [] });
    port.postMessage({ moved: n });
    look();
  } catch (e) {
    await keep().catch(() => {});
    port.postMessage({ unmoved: e.message });
  }
}

// ---- the key -----------------------------------------------------------------------------------------------------

let given = null; // called once there is a key to open Drive with
let sure = null; // called once somebody has said that a new key is theirs
let turn = 0, waits = false; // the codes are counted, since only the last one is waited for
/** This computer shows a code, and another one leaves the key for it once somebody has typed it there. */
async function waitToBeLetIn() {
  waits = true;
  for (const mine = ++turn; ; ) {
    await sleep(EVERY);
    if (mine !== turn) return;
    try {
      const r = told('joined');
      if (!r) continue;
      waits = false;
      if (r.key === 'ready') given?.();
      return all(r);
    } catch (e) { if (!e.later) { waits = false; return all({ key: 'no', why: e.message }); } }
  }
}
async function doKey(port, { do: what, id, value }) {
  try {
    let got = null;
    if (what === 'newWords') got = words(call('newWords'));
    else if (what === 'askApp') got = words(call('askApp', new Bytes().byte(value === 'door' ? 1 : 0)));
    else if (what === 'join') { got = words(call('join')); if (waits) all({ key: 'no', why: 'Another window of Drive shows a newer code.' }); waitToBeLetIn(); }
    else if (what === 'stopJoining') { turn++; waits = false; call('stopJoining'); }
    else if (what === 'letIn') call('letIn', new Bytes().raw(text(value)));
    else if (what === 'door') { call('door'); await keep(); how = 'door'; say({ ...state, how }); }
    else if (what === 'roots') got = told('roots');
    else if (what === 'begin') { call('goOn'); (sure ?? given)?.(); }
    else if (what === 'again') got = told('key', new Bytes().byte(3)); // the same keys, as another computer may have gone on by now
    else if (what === 'keep') { call('keep', new Bytes().num(value)); await keep(); look(); }
    else {
      // Anybody can send a browser here with a no in the address, so it does nothing but end the waiting.
      if (what === 'answer' && value === 'denied') throw new Refused('You said no in Allodial Key, so nothing was opened.');
      // 300 keys are 21,698 characters.
      if (what === 'answer' && (value.length % 2 || value.length > 1e5 || !/^[0-9a-f]+$/.test(value))) throw new Refused('The answer from Allodial Key can’t be read.');
      const r = told('key', what === 'words' ? new Bytes().byte(0).raw(text(value)) : what === 'answer' ? new Bytes().byte(1).raw(unhex(value)) : new Bytes().byte(2));
      if (r.key === 'ready') given?.();
      all(r);
    }
    port.postMessage({ did: id, value: got });
  } catch (e) {
    port.postMessage({ undid: id, why: e.message });
    if (what === 'answer') all({ key: 'no', why: e.message }); // another window waits for it
  }
}

/** This browser forgets the key and everything it knows. */
async function leave() {
  broken = 'closed';
  await writing.catch(() => {});
  db.close();
  await done(indexedDB.deleteDatabase(db.where)).catch(() => {});
  all({ left: true });
  close();
}

// ---- the beat ------------------------------------------------------------------------------------------------------

function browser(computer) {
  if (computer) return computer; // the desktop app says what it is called
  const u = navigator.userAgent;
  const what = navigator.brave ? 'Brave' : /Firefox/.test(u) ? 'Firefox' : /Edg\//.test(u) ? 'Edge' : /Chrome/.test(u) ? 'Chrome' : /Safari/.test(u) ? 'Safari' : 'Browser';
  const where = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iPhone' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : '';
  return where ? `${what} on ${where}` : what;
}

/** The desktop app has a key for the notes in the keyring of the system, if there is one. A browser has nothing like it,
 *  and then the key of Drive isn't kept anywhere. */
async function ownLock() {
  if (location.protocol !== 'allodial:') return new Uint8Array();
  return new Uint8Array(await (await fetch('/lock')).arrayBuffer());
}

async function main() {
  for (let open = false; !open; ) {
    try {
      engine ??= (await WebAssembly.instantiateStreaming(fetch('/engine.wasm'), { page })).instance.exports;
      const [store, mode, computer] = (await (await fetch('/store')).text()).split('\n');
      const b = await openNotes(store);
      lock ??= await ownLock();
      const r = told('open', new Bytes().bytes(text(browser(computer))).bytes(lock).raw(new Uint8Array(await new Blob(b.list).arrayBuffer())));
      if (!r.open) {
        db.close();
        if (mode === 'try' && !r.locked) { call('key', new Bytes().byte(2)); continue; }
        await new Promise((ok) => { given = ok; say({ online: true, safe: true, notes: [], needs: r.locked || 'new', number: r.number }); });
        given = null;
        say({ online: true, safe: false, notes: [] });
        continue;
      }
      how = r.open;
      // Nothing is written before somebody has said that the key is theirs. If they close the window now, it's as if nothing was.
      if (r.found) {
        await new Promise((ok) => { sure = ok; say({ online: true, safe: true, notes: [], needs: 'sure', found: r.found }); });
        sure = null;
        say({ online: true, safe: false, notes: [] });
      }
      await keep();
      open = true;
    } catch (e) {
      console.error(e);
      if (e instanceof Refused && !e.later) say({ online: true, safe: false, notes: [e.message], stopped: true });
      else say({ online: false, safe: false, notes: [] });
      await sleep(2000);
    }
  }
  look();
  for (;;) {
    let more = false;
    try {
      const r = told('round');
      await keep();
      if (r.new) look();
      how = r.how;
      say({ online: r.online, safe: r.safe, over: r.over, newer: r.newer, generation: r.generation, number: r.number, notes: r.notes });
      if (r.online) {
        for (let n = -1; n !== dirty; ) { n = dirty; await keep(); }
        more = told('beat');
        await keep();
      }
    } catch (e) {
      if (!e.later) { console.error(e); say({ online: true, safe: false, notes: [e.message], stopped: !!broken }); }
    }
    await sleep(more ? 0 : EVERY);
  }
}
main();
