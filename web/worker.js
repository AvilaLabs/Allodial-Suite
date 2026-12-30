// The part that talks to the host. It runs once for all the windows of a browser, holds the engine, and is
// the only thing here that can connect to anything.
'use strict';
if (location.host === 'allodial.invalid') importScripts('phone/send.js'); // the app for phones

const EVERY = 1000, EVERY_AWAY = 10e3; // between two blocks, here and at a server. The same when nobody looks, since the host could tell otherwise
const PIECE = 1024 * 1024 - 20;
const ASK = { open: 0, round: 1, beat: 2, writes: 3, view: 4, begin: 5, part: 6, forget: 7, change: 8, count: 9, want: 10, unseal: 11, next: 12, remove: 13, key: 14, newWords: 15, askApp: 16, roots: 17, keep: 18, goOn: 19, password: 20, check: 21, cut: 22, sealDraft: 23, openDraft: 24, signNew: 25, signRead: 26, signYes: 27, signUse: 28, signMay: 29, signLook: 30, signGive: 31, signOver: 32, drawing: 33, forApp: 34, share: 35 };

// These are about where the files are.
Object.assign(ASK, { use: 40, knows: 41, letIn: 42, lacks: 43, bring: 44, pass: 45, stale: 46, full: 47, where: 48, nameNext: 49, lacking: 50, drop: 51, free: 52, gone: 53, lost: 54, plan: 55, meet: 56 });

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
    return x.status === 200 ? 1 : x.status;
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

class Refused extends Error { constructor(why, later, wait) { super(why); this.later = later; this.wait = wait; } }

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
  const r = indexedDB.open('drive-' + name, 3);
  r.onupgradeneeded = ({ oldVersion: old }) => {
    // The first kind had the key in it, for everybody to read.
    if (old < 2) for (const s of ['entries', 'small']) { if (r.result.objectStoreNames.contains(s)) r.result.deleteObjectStore(s); r.result.createObjectStore(s); }
    r.result.createObjectStore('drafts');
  };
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
let writing = Promise.resolve(), dirty = 0, counts = 0; // how many changes there were, and how many of them the last round knew
function keep() {
  return (writing = writing.catch(() => {}).then(async () => {
    for (let b; (b = call('writes')).length || changed.size; ) {
      const t = db.transaction(['entries', 'small', 'drafts'], 'readwrite', { durability: 'strict' });
      // A draft goes in the same step in which its file is saved, so it never comes back beside what it became.
      for (const key of changed) noteDraft(t.objectStore('drafts'), key);
      changed.clear();
      for (const [kind, place, body] of writes(b)) {
        if (kind === 0) t.objectStore('entries').put(body, +place);
        else if (kind === 1) t.objectStore('entries').delete(IDBKeyRange.lowerBound(+place));
        else t.objectStore('small').put(body, place);
      }
      await done(t);
    }
  }));
}

// ---- drafts, which are what is open in a window and not saved yet -------------------------------------------------

// Under `<file>.<window>` is what it belongs to and the list of its pieces, and under `<file>.<window>/<number>` is each piece.
// Everything is sealed under the key of the notes. A new draft only writes the pieces that the last one didn't have.
const drafts = new Map(), changed = new Set(), taken = new Map();
let drafting = Promise.resolve(), order = 0;
const inTurn = (f) => (drafting = drafting.catch(() => {}).then(f));
const under = (key) => IDBKeyRange.bound(key + '/', key + '/\uffff');
const placeOf = (key) => new Bytes().bytes(text(key));

function noteDraft(store, key) {
  const d = drafts.get(key);
  if (d?.about) store.put(call('sealDraft', placeOf(key).raw(text(JSON.stringify({ ...d.about, list: d.list })))), key);
  else store.delete(key);
  if (!d || d.over && !d.about) { store.delete(under(key)); drafts.delete(key); }
}

/** Everything from the first look at how things are until it is on its way to the disk happens in one go, so nothing can come in between. */
async function writeDraft(port, { key, about, bytes }, when) {
  const landed = port.saves.get(about.file);
  if (landed?.began > when || !windows.has(port)) return;
  // The window may not have heard yet that a save went through.
  if (landed && (about.on === 'mine' || about.on === landed.from)) about.on = landed.ver;
  if (about.on === 'mine') about.on = null;
  let d = drafts.get(key);
  if (!d) drafts.set(key, (d = { port, known: new Map(), next: 0 }));
  const cuts = call('cut', new Bytes().raw(bytes)), v = new DataView(cuts.buffer), known = new Map(), list = [], fresh = [];
  for (let i = 0, at = 0; i < cuts.length; i += 20) {
    const n = v.getUint32(i), hash = String.fromCharCode(...cuts.subarray(i + 4, i + 20));
    let id = known.get(hash) ?? d.known.get(hash);
    if (id === undefined) { id = d.next++; fresh.push([id, call('sealDraft', placeOf(`${key}/${id}`).raw(bytes.subarray(at, at + n)))]); }
    known.set(hash, id);
    list.push(id);
    at += n;
  }
  const same = d.about && !fresh.length && d.list.join() === list.join() && d.about.on === about.on && d.about.name === about.name;
  const old = [...d.known].filter(([hash]) => !known.has(hash));
  Object.assign(d, { known, list, about, when });
  if (same) return;
  // It is with the system then, which is enough if only this browser stops. Waiting for the disk each time would wear it out.
  const t = db.transaction('drafts', 'readwrite', { durability: 'relaxed' }), store = t.objectStore('drafts');
  for (const [id, b] of fresh) store.put(b, `${key}/${id}`);
  for (const [, id] of old) store.delete(`${key}/${id}`);
  noteDraft(store, key);
  await done(t);
}

/** These files are saved. What a window wrote after it asked for that goes on from there, and the rest isn't needed any more. */
function landed(port, began, changes, made) {
  for (const { file, from, content, draft } of changes) {
    if (draft) { drafts.delete(draft); changed.add(draft); }
    if (content?.[0] !== 'blob' || !made[file]) continue;
    port.saves.set(file, { began, from, ver: made[file] });
    for (const [key, d] of drafts) if (d.port === port && d.about?.file === file) {
      if (d.when < began) d.about = null; else d.about.on = made[file];
      changed.add(key);
    }
  }
}

/** A window is done with a file, or gone. What isn't saved yet stays until it is. */
function endDrafts(which) {
  for (const [key, d] of drafts) if (which(key, d)) { d.over = true; if (!d.about) changed.add(key); }
  if (changed.size && db) keep().catch(() => {});
}

/** What windows left behind that aren't there any more. */
async function leftDrafts(port) {
  const held = new Set((await self.navigator.locks?.query().catch(() => null))?.held.map((l) => l.name));
  const there = (w) => held.has('allodial-window-' + w) || [...windows].some((p) => p.win === w), of = (key) => key.split('/')[0].split('.')[1];
  const s = db.transaction('drafts').objectStore('drafts'), keys = await done(s.getAllKeys()), out = [];
  const left = keys.filter((k) => !there(of(k)) && !there(taken.get(k.split('/')[0]))), notes = left.filter((k) => !k.includes('/'));
  for (const key of notes) {
    const sealed = await done(db.transaction('drafts').objectStore('drafts').get(key));
    if (!sealed || there(taken.get(key))) continue;
    try { out.push({ key, ...JSON.parse(words(call('openDraft', placeOf(key).raw(sealed)))) }); taken.set(key, port.win); } catch (e) { console.warn(e); }
  }
  const alone = left.filter((k) => k.includes('/') && !notes.includes(k.split('/')[0]));
  if (alone.length) { const t = db.transaction('drafts', 'readwrite'); for (const k of alone) t.objectStore('drafts').delete(k); await done(t); }
  return out;
}
async function draftBytes({ key, list }) {
  const s = db.transaction('drafts').objectStore('drafts'), all = await Promise.all(list.map((n) => done(s.get(`${key}/${n}`))));
  if (all.includes(undefined)) throw new Error('A part of the draft is missing.');
  return new Blob(all.map((b, i) => call('openDraft', placeOf(`${key}/${list[i]}`).raw(b))));
}
async function doDraft(port, m) {
  const when = ++order;
  try {
    const value = await inTurn(() => (m.draft === 'left' ? leftDrafts(port) : m.draft === 'bytes' ? draftBytes(m) : m.draft === 'over' ? endDrafts((k) => k === m.key) : writeDraft(port, m, when)));
    port.postMessage({ did: m.id, value });
  } catch (e) { port.postMessage({ undid: m.id, why: e.message }); }
}

// ---- the windows ---------------------------------------------------------------------------------------------

const windows = new Set(); // the port of each
const all = (m) => windows.forEach((p) => p.postMessage(m));
let lock = null, view = null, state = { online: true, safe: false, notes: [] }, how = null; // `how` says where the key came from, and nothing is safe before the first round has said so

/** Tells the windows how things are, at once if that was quiet for a while. With many files it takes longer, and
 *  then it happens less often, so it takes only a part of the time. The wait has a limit, since a computer that
 *  stood still for a moment would make it much too long. */
let looking = 0, next = 0, known = new Map(); // what the windows know of each file, as the engine wrote it
/** How things are, with only those files that are different from the last time. */
function news() {
  const lines = words(call('view')).split('\n'), end = lines.pop(), all = new Map(), files = [];
  for (const line of lines.slice(1)) {
    const one = line.endsWith(',') ? line.slice(0, -1) : line, id = one.slice(7, 39); // it begins with {"id":"
    all.set(id, one);
    if (known.get(id) !== one) files.push(JSON.parse(one));
  }
  const gone = [...known.keys()].filter((id) => !all.has(id));
  known = all;
  return { ...JSON.parse(lines[0] + end), files, gone };
}
/** The same with all files, for a window that knows none. */
const whole = () => ({ ...view, files: [...known.values()].map((one) => JSON.parse(one)), whole: true });
function look() {
  looking ||= setTimeout(() => {
    looking = 0;
    const t = performance.now();
    all({ view: (view = news()) });
    next = performance.now() + Math.min((performance.now() - t) * 6, 3000) + 30;
  }, Math.max(0, next - performance.now()));
}
function say(next) {
  next = { how, kept: !!lock?.length, ...next, place: { ...place, waits: waiting.size ? [...waiting][0].message : null } };
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  all({ state });
}

/** Something new is in the notes. At a server it can take seconds until the next round, and it isn't safe there before that. */
function unsent() {
  dirty++;
  if (AWAY.test(place.at) && state.safe) say({ ...state, safe: false });
}

function connect(port) {
  windows.add(port);
  // In the desktop app the port is the worker itself, so these can't have the name of a function in here.
  port.made = new Map();
  port.saves = new Map();
  port.onmessage = ({ data: m }) => {
    if ('hidden' in m) sight(!m.hidden);
    else if (m.hello) { if (view && !windows.has(port)) port.postMessage({ view: whole() }); windows.add(port); port.win = m.hello; }
    else if (m.bye) { windows.delete(port); endDrafts((k, d) => d.port === port); signStep(port, ['over']); }
    else if (m.draft) doDraft(port, m);
    else if (m.job) work(port, m);
    else if (m.get) fetchFile(port, m);
    else if (m.small) smallPicture(port, m);
    else if (m.next) nextKey(port, m.next);
    else if (m.remove) removeForGood(port, m);
    else if (m.do) doKey(port, m);
    else if (m.leave) leave();
  };
  if (view) port.postMessage({ view: whole() });
  port.postMessage({ state });
}
// The desktop app has one window, and a worker that belongs to it.
if ('onconnect' in self) self.onconnect = (e) => connect(e.ports[0]);
else connect(self);

// ---- out of sight ----------------------------------------------------------------------------------------------

/** On a phone nothing goes on while it shows something else, except what is on its way already, and that for ten seconds. The server sees from
 *  this when somebody has Drive open. A computer sends its blocks all the time, so there it can't tell. */
const LEAVES = 10e3;
let left = null, turning = null, turned = null;
const turn = () => (turning ??= new Promise((ok) => { turned = ok; }));
function sight(there) {
  if (there === (left == null)) return;
  left = there ? null : performance.now();
  turned?.();
  turning = turned = null;
}
const asleep = () => left != null && (state.safe && counts === dirty && !last.size && !moves || performance.now() - left > LEAVES);
const awake = async () => { while (asleep()) await turn(); };
/** The same as sleep, but it ends when somebody comes or goes. Whoever has just gone wants the last of it to be sent, so that doesn't wait for the
 *  next beat. */
const pause = (ms) => Promise.race([sleep(left == null ? ms : Math.min(ms, 500)), turn()]);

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

/** No connection, no room, or no place at the server for now. What was asked is all right, so it is asked again later. */
const LATER = [401, 403, 421, 503, 507];
async function post(b) {
  if (AWAY.test(place.at) || moves) await awake(); // the host on this phone can be asked at any time
  const r = await fetch('/', { method: 'POST', body: b });
  const a = new Uint8Array(await r.arrayBuffer());
  if (LATER.includes(r.status)) throw new Refused(words(a.slice(0, 200)), true, r.status === 503 ? 5e3 : 30e3);
  if (!r.ok) throw new Refused(`The host says: ${words(a.slice(0, 200))}`);
  return a;
}
/** Goes on trying for as long as that is why. `until` ends it. */
const waiting = new Set();
async function patiently(f, until) {
  let why = null;
  try {
    for (;;) {
      try { return await f(); } catch (e) { if (e instanceof Refused && !e.later) throw e; waiting.delete(why); why = e; }
      if (until?.()) throw new Refused(why.message, true);
      if (why.wait) { waiting.add(why); say({ ...state }); }
      await pause(why.wait ?? 2000);
      await awake();
    }
  } finally { if (waiting.delete(why)) say({ ...state }); } // not before it has worked, as the next try can take long as well
}

/** `soon` says that this is probably replaced again in a moment. */
async function send(blob, progress, soon) {
  const n = +words(call('begin', new Bytes().byte(soon ? 1 : 0)));
  try {
    for (let at = 0; at < blob.size; at += PIECE) {
      const part = new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer().catch(() => { throw new Refused('The file on your computer was moved or changed while it was on its way. Add it again.'); }));
      const piece = call('part', new Bytes().num(n).raw(part));
      // Once the files are at another server, the rest of this isn't of any use at the old one.
      const [stored] = await patiently(() => post(piece), () => told('stale', new Bytes().num(n)));
      if (stored !== 1) throw new Refused('The host has something else under the name of a piece.');
      progress(Math.min(1, (at + PIECE) / blob.size));
    }
    return n;
  } catch (e) { call('forget', new Bytes().num(n)); throw e; }
}

const last = new Map(); // the last job of each file, since they have to happen in order
function work(port, { job, changes }) {
  const began = ++order;
  const files = changes.map((c) => c.file);
  const before = [...files, ...changes.map((c) => c.place?.[0])].map((f) => last.get(f)).filter(Boolean);
  const p = Promise.allSettled(before).then(() => doIt(port, job, changes, began)).catch((e) => {
    port.postMessage({ failed: job, files, why: e.message });
  }).finally(() => { for (const f of files) if (last.get(f) === p) last.delete(f); });
  files.forEach((f) => last.set(f, p));
}

async function doIt(port, job, changes, began) {
  const sent = [];
  // What was sent while the files moved to a server is at the old host, so it is sent once more.
  const lacks = (c) => c.content?.[0] === 'blob' && (!c.sent || told('stale', new Bytes().num(c.sent)));
  try {
    const made = await patiently(async () => {
      while (changes.some(lacks)) for (const c of changes) if (lacks(c))
        sent.push(c.sent = await uploads(() => send(c.content[1], (p) => port.postMessage({ moving: c.file, p }), c.goesOn)));
      const b = new Bytes();
      for (const c of changes) {
        const { file, place, content, base, side, sent, goesOn } = c;
        b.raw(unhex(file));
        if (!place) b.byte(0); else if (!place[0]) b.byte(1).bytes(text(place[1])); else b.byte(2).raw(unhex(place[0])).bytes(text(place[1]));
        if (!content) b.byte(0);
        else if (content[0] === 'folder') b.byte(1);
        else if (content[0] === 'deleted') b.byte(2);
        else if (content[0] === 'blob') b.byte(3).num(sent).num(Math.floor((content[2] || Date.now()) / 1000));
        else b.byte(4).raw(unhex(content[1])).raw(unhex(content[2]));
        // A window that writes again before it heard back goes on from what it wrote before.
        const from = c.from = base === 'mine' || !base && content?.[0] === 'blob' ? port.made.get(file) : base;
        if (base === 'mine' && !from) throw new Refused('What came before it couldn’t be saved.');
        if (from && side) b.byte(2).raw(unhex(from)).raw(unhex(side)); else if (from) b.byte(1).raw(unhex(from)); else b.byte(0);
        b.byte(goesOn ? 1 : 0);
      }
      unsent();
      const made = told('change', b);
      landed(port, began, changes, made);
      return made;
    });
    for (const [f, v] of Object.entries(made)) port.made.set(f, v);
    await keep();
    port.postMessage({ done: job, files: changes.map((c) => c.file), made });
    look();
  } finally { for (const n of sent) call('forget', new Bytes().num(n)); }
}

const bringFile = (file, version, progress) => downloads(async () => {
  const which = () => new Bytes().raw(unhex(file)).raw(unhex(version)), n = +words(call('count', which())), parts = [];
  for (let i = 0; i < n; i++) {
    const want = call('want', which().num(i));
    const got = await post(want).catch((e) => { throw e instanceof Refused ? e : new Refused('No connection. It opens once there is one.', true); });
    parts.push(new Blob([call('unseal', which().num(i).raw(got))]));
    if (n > 4) progress?.((i + 1) / n);
  }
  return new Blob(parts);
});
async function fetchFile(port, { get, file, version }) {
  try { port.postMessage({ got: get, blob: await bringFile(file, version, (p) => port.postMessage({ getting: get, p })) }); } catch (e) { port.postMessage({ got: get, why: e.message, later: !!e.later }); }
}
/** Makes a small picture of one, in here so that no window has to wait for it. `blob` is the whole one if the window has it. */
async function smallPicture(port, { small, file, version, blob, type }) {
  try {
    const whole = await createImageBitmap(blob || (await bringFile(file, version))), k = Math.min(1, 480 / Math.min(whole.width, whole.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(whole.width * k)), Math.max(1, Math.round(whole.height * k)));
    c.getContext('2d').drawImage(whole, 0, 0, c.width, c.height);
    whole.close();
    port.postMessage({ got: small, blob: await c.convertToBlob({ type, quality: 0.85 }) });
  } catch (e) { port.postMessage({ got: small, why: e.message, later: !!e.later }); }
}

/** Lets go of all that isn't in use in these files, or takes that back. What was asked for before comes first. */
async function removeForGood(port, { remove, files, gone }) {
  try {
    await Promise.allSettled(files.map((f) => last.get(f)).filter(Boolean));
    const b = new Bytes().byte(gone ? 1 : 0);
    for (const f of files) b.raw(unhex(f));
    const n = told('remove', b);
    unsent();
    await keep();
    all({ view: (view = news()) });
    port.postMessage({ removed: remove, n });
    look();
  } catch (e) { port.postMessage({ unremoved: remove, why: e.message }); }
}

/** After a computer was stolen, or after another one said so. */
async function nextKey(port, { to, only }) {
  try {
    const n = told('next', to == null ? new Bytes().byte(0) : new Bytes().byte(only ? 2 : 1).num(Math.floor(to / 1000)));
    unsent();
    await keep();
    // Somebody else has the place there by now. Nothing was changed, and the keys wait until somebody has said what to do.
    if (n.taken) return port.postMessage({ moved: n });
    say({ ...state, over: false, safe: false, notes: [] });
    port.postMessage({ moved: n });
    look();
  } catch (e) {
    await keep().catch(() => {});
    port.postMessage({ unmoved: e.message });
  }
}

// ---- where the files are ----------------------------------------------------------------------------------------

// `at` is the server that the app talks to, and zeros mean this computer. The app says so, and not every one of them has servers.
let place = { at: null }, moves = null;
const AWAY = /[1-9a-f]/;

/** The app for phones passes on bytes, and no text. */
const server = (what) => fetch('/server', { method: 'POST', body: text(what) });

async function askStorage(what = '') {
  const r = await server(what), a = await r.text();
  if (!r.ok) throw new Refused(a || 'This Drive can’t use a server.');
  return tellPlace(JSON.parse(a));
}
function tellPlace(s) {
  s.free &&= Math.floor(s.free / 1e8) * 1e8; // this changes all the time, and nobody needs it that exactly
  place = { ...place, ...s, can: true };
  call('use', new Bytes().raw(unhex(s.at)).raw(text(s.server?.way || '')));
  call('gone', (s.before || []).filter((b) => b.gone).reduce((w, b) => w.raw(unhex(b.at)), new Bytes()));
  return s;
}
/** Another computer has said where the files are by now. It is only shown, since nobody here has agreed to it yet. */
async function lookOn(code) {
  if ((place.on?.code || null) === code) return;
  let on = null;
  try { if (code) on = { ...JSON.parse(await (await server('read ' + code)).text()), code }; } catch { return; }
  place = { ...place, on };
}
/** Another window of the app may have changed it. Nothing begins before this is known, or Drive would take one host for the other. */
async function lookAtStorage() {
  if (place.can === false) return;
  try { await askStorage(); } catch (e) {
    if (place.can) return;
    if (!(e instanceof Refused)) throw e;
    place = { ...place, can: false };
  }
}

/** Brings every piece to the server that somebody said yes to. All goes on as before until it is there, and then the app changes over in
 *  one step. After that each round reads what others did here meanwhile, brings the last pieces, and says everything there. */
// `leaving` says that somebody else has the old server by now, so what it doesn't give any more is left behind.
let leaving = false;
async function moveThere() {
  if (moves || !place.next?.begun || place.failed) return;
  const { at, word } = place.next, to = () => new Bytes().raw(unhex(at)), mine = (moves = { over: false }), kept = leaving, off = () => mine.over || !place.next?.begun; // another window can stop it too, or be done first
  const step = few(3);
  mine.end = new Promise((ok) => { mine.ended = ok; });
  try {
    if (AWAY.test(at)) await patiently(async () => call('letIn', to().raw(unhex(word))), off);
    for (let from = 0, all = 1, done = 0, gone = 0; from < all && !off(); ) {
      const r = await patiently(async () => told('lacks', to().num(from)), off);
      all = r.all; from = r.next;
      done = from - r.lacks.length;
      const tell = () => { place = { ...place, moving: { done, all, gone } }; say({ ...state }); };
      tell();
      await Promise.all(r.lacks.map((n) => step(async () => {
        if (off()) return;
        // Only a server that can't be reached is asked again then. A no stays a no.
        const got = await patiently(() => post(call('bring', new Bytes().num(n))).catch((e) => { if (!kept || !(e instanceof Refused) || e.wait === 5e3) throw e; }), off), ask = got ? call('pass', to().num(n).raw(got)) : '';
        if (!ask.length) gone++;
        else if ((await patiently(() => post(ask), off))[0] !== 1) throw new Refused('There is something else under the name of a piece.');
        done++;
        tell();
      })));
      await sleep(0);
    }
    if (off()) return;
    if (!place.server) await askStorage('near'); // files that open without a connection now should go on doing so
    await askStorage('use');
    place = { ...place, moved: true };
  } catch (e) {
    if (!off()) { place = { ...place, failed: e.message }; console.error(e); }
  } finally {
    moves = null;
    place = { ...place, moving: null };
    say({ ...state });
    mine.ended();
  }
}

/** Somebody else has the server by now. Brings everything back to this computer, as far as it can still be had, and says what is missing. */
async function leaveServer() {
  leaving = true;
  try {
    place = { ...place, failed: null, moved: false };
    if (AWAY.test(place.at)) {
      await askStorage('home');
      await askStorage('begin');
      moveThere();
      await moves?.end;
      if (AWAY.test(place.at)) throw new Refused(place.failed || 'Moving them back was stopped.');
    }
  } finally { leaving = false; }
}
const HOME = () => new Bytes().raw(new Uint8Array(32));

/** Copies what isn't on this computer yet, if somebody wants all of it here too. The app keeps what passes through it. */
let keeping = false;
async function keepHere() {
  if (keeping || !place.near || !place.server) return;
  keeping = true;
  const here = HOME, step = few(2);
  try {
    for (let from = 0, all = 1; from < all && place.near; ) {
      const r = told('lacks', here().num(from));
      all = r.all; from = r.next;
      let done = from - r.lacks.length;
      await Promise.all(r.lacks.map((n) => step(async () => {
        if (!place.near) return;
        await patiently(() => post(call('bring', new Bytes().num(n))), () => !place.near);
        place = { ...place, copying: { done: ++done, all } };
        say({ ...state });
      })));
      await sleep(0);
    }
  } catch (e) { console.warn(e); } finally {
    keeping = false;
    place = { ...place, copying: null };
    say({ ...state });
  }
}

/** Removes the copies here, as far as the server shows that it has the same. What the engine finds unsent ends it, and what is gone by then
 *  can be had from the server. */
async function freeHere() {
  const ready = () => place.server && !place.near && !moves && !place.next?.begun && place.notes === place.at && state.online && state.safe && counts === dirty && !last.size;
  const wait = 'Not everything is on the server yet, so nothing was removed.';
  if (place.near) throw new Refused('Everything is to be kept on this computer too, so nothing was removed.');
  if (!ready()) throw new Refused(wait);
  let bytes = 0, stay = 0;
  try {
    for (let from = 0, all = 1; from < all; ) {
      if (!ready()) { if (!from) throw new Refused(wait); return { bytes, stay, stopped: true }; }
      const r = told('free', new Bytes().num(from));
      bytes += r.bytes; stay += r.stay; all = r.all; from = r.next;
      place = { ...place, freeing: from < all ? { done: from, all } : null };
      say({ ...state });
      await sleep(0);
    }
    return { bytes, stay };
  } finally { place = { ...place, freeing: null }; say({ ...state }); }
}

/** What is known about a plan at the server of Avila Labs. If it was paid for, there is a place for this key after this. */
async function planThere() {
  const { ours } = place;
  if (!ours) throw new Refused('No plans are sold yet');
  if (place.at !== ours && place.next?.at !== ours) await askStorage('ours');
  const r = told('plan', new Bytes().raw(unhex(ours)));
  return { ...r, server: place.at === ours ? place.server : place.next, knows: r.place && db && how ? JSON.parse(words(call('knows', new Bytes().raw(unhex(ours))))) : null };
}

/** `look` reads a code and connects, and nothing about the files goes there. `yes` is for all that comes after. */
async function doStorage(what, value) {
  if (what === 'free') return freeHere();
  if (what === 'plan') return planThere();
  if (what === 'ours') return { server: (await askStorage('ours')).next };
  if (what === 'lost') return told('lost');
  if (what === 'meet') return told('meet', new Bytes().raw(unhex(place.at)).byte(+value.free).raw(value.lead ? unhex(value.lead) : new Uint8Array(0)));
  if (what === 'gone') { const used = value === place.at; await askStorage('gone ' + value); if (used) place = { ...place, failed: null, moved: true }; }
  else if (what === 'home') await askStorage('home');
  else if (what === 'look') {
    const s = await askStorage('look ' + value.trim());
    if (!s.next) return { server: s.server, same: true };
    return { server: s.next, knows: db && how ? JSON.parse(words(call('knows', new Bytes().raw(unhex(s.next.at))))) : null };
  }
  if (what === 'yes') { place = { ...place, failed: null, moved: false }; await askStorage('begin'); moveThere(); }
  else if (what === 'stop') { if (moves) moves.over = true; place = { ...place, failed: null, chosen: false }; await askStorage('stop'); }
  // At the first start. It is only written down once there is a key, and until then it is the one that is asked about each key.
  else if (what === 'first') { place = { ...place, chosen: true }; call('use', new Bytes().raw(unhex(place.next.at))); }
  else if (what === 'begin') { place = { ...place, failed: null }; sure?.(); }
  else if (what === 'near') { await askStorage(value ? 'near' : 'far'); keepHere(); }
  else if (what === 'address') await askStorage('address ' + value.trim());
  else if (what === 'full') return JSON.parse(words(call('full')));
  // Which key comes next is said before anything goes there. Without a value for `next` it is the server in use.
  else if (what === 'next') {
    const at = unhex((place.next && !place.next.begun ? place.next : place).at);
    if (place.next && !place.next.begun) call('letIn', new Bytes().raw(at).raw(unhex(place.next.word)));
    if (!told('nameNext', new Bytes().raw(at).raw(text(value)))) throw new Refused('This server expects another key already, and not the next one from your words. So somebody else who has your key was there first. Look under Computers for one that you don’t know, and lock it out');
  }
  else if (what === 'lacking') return told('lacking', HOME());
  else if (what === 'leave') await leaveServer();
  else if (what === 'drop') call('drop');
  say({ ...state });
  return null;
}

// ---- the key -----------------------------------------------------------------------------------------------------

let given = null; // called once there is a key to open Drive with
let sure = null; // called once somebody has said that a new key is theirs
async function doKey(port, { do: what, id, value }) {
  try {
    let got = null;
    if (what === 'newWords') got = words(call('newWords', new Bytes().raw(value)));
    else if (what === 'choose') call('password', new Bytes().raw(text(value.normalize('NFKD'))));
    else if (what === 'check') call('check', new Bytes().raw(text(value)));
    else if (what === 'drawing') got = words(call('drawing', new Bytes().raw(text(value))));
    else if (what === 'forApp') got = [...call('forApp', new Bytes().byte(value[0] === 'pay' ? 2 : 1).raw(text(value[1])))].map((x) => x.toString(16).padStart(2, '0')).join('');
    else if (what === 'share') { got = told('share', new Bytes().raw(text(value))); await keep(); say({ ...state, sharing: got }); }
    else if (what === 'askApp') got = words(call('askApp', new Bytes().byte(value ? 1 : 0)));
    else if (what === 'device') got = signStep(port, value);
    else if (what === 'roots') got = told('roots');
    else if (what === 'storage') got = await doStorage(...value);
    else if (what === 'begin') { call('goOn'); (sure ?? given)?.(); }
    else if (what === 'again') got = told('key', new Bytes().byte(3)); // the same keys, as another computer may have gone on by now
    else if (what === 'keep') { call('keep', new Bytes().num(value)); await keep(); look(); }
    else {
      // Anybody can send a browser here with a no in the address, so it does nothing but end the waiting.
      if (what === 'answer' && value === 'denied') throw new Refused('You said no in Allodial Key, so nothing was opened.');
      // 300 keys are 21,698 characters.
      if (what === 'answer' && (value.length % 2 || value.length > 1e5 || !/^[0-9a-f]+$/.test(value))) throw new Refused('The answer from Allodial Key can’t be read.');
      const r = told('key', what === 'words' ? new Bytes().byte(0).raw(text(value)) : what === 'password' ? new Bytes().byte(4).raw(text(value.normalize('NFKD'))) : what === 'answer' ? new Bytes().byte(1).raw(unhex(value)) : what === 'handed' ? new Bytes().byte(5).raw(unhex(value)) : new Bytes().byte(2));
      if (r.key === 'ready') given?.();
      if (signing) signSoon(3);
      all(r);
    }
    port.postMessage({ did: id, value: got });
  } catch (e) {
    port.postMessage({ undid: id, why: e.message });
    if (what === 'answer') all({ key: 'no', why: e.message }); // another window waits for it
  }
}

// ---- signing in on one device with another --------------------------------------------------------------------------------

/** The window that somebody is doing it in, which can only be one. What the engine has for it goes when that window or its dialog closes,
 *  and otherwise with the time. */
let signing = null;
function signSoon(minutes) { clearTimeout(signing.timer); signing.timer = setTimeout(signOver, minutes * 60e3); }
function signOver() {
  clearTimeout(signing?.timer);
  signing = null;
  try { call('signOver'); } catch (e) { console.warn(e); }
}
/** `new`, `read`, `yes` and `use` are for the new device, and `may`, `look` and `give` for the one where Drive is open. */
function signStep(port, [step, value]) {
  if (step === 'over') { if (signing?.port === port) signOver(); return null; }
  if (step === 'new' || step === 'may') { if (signing) signOver(); signing = { port }; }
  if (signing?.port !== port) throw new Refused('This was stopped, because it was begun in another window or took too long. Start again.');
  signSoon(step === 'yes' ? 10 : 3);
  const out = call({ new: 'signNew', read: 'signRead', yes: 'signYes', use: 'signUse', may: 'signMay', look: 'signLook', give: 'signGive' }[step], new Bytes().raw(typeof value === 'string' ? text(value.normalize('NFKD')) : value || new Uint8Array()));
  if (step === 'use') { signOver(); given?.(); return null; }
  return step === 'new' || step === 'give' ? { code: out.slice(0, -8), letters: words(out.slice(-8)) } : words(out);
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

/** The desktop app has a key for the notes in the keyring of the system, if there is one, and the app for phones has one in the
 *  key store. A browser has nothing like it,
 *  and then the key of Drive isn't kept anywhere. */
async function ownLock() {
  if (location.protocol !== 'allodial:' && location.host !== 'allodial.invalid') return new Uint8Array();
  return new Uint8Array(await (await fetch('/lock')).arrayBuffer());
}

async function main() {
  for (let open = false; !open; ) {
    try {
      engine ??= (await WebAssembly.instantiateStreaming(fetch('/engine.wasm'), { page })).instance.exports;
      const [store, mode, computer] = (await (await fetch('/store')).text()).split('\n');
      const b = await openNotes(store);
      lock ??= await ownLock();
      await lookAtStorage();
      const r = told('open', new Bytes().bytes(text(browser(computer))).bytes(lock).raw(new Uint8Array(await new Blob(b.list).arrayBuffer())));
      if (!r.open) {
        db.close();
        if (r.stranger) {
          // The server in the code has nothing under this key. Whoever typed another key by mistake sees it here.
          await new Promise((ok) => { sure = ok; say({ online: true, safe: true, notes: [], needs: 'place' }); });
          sure = null;
          say({ online: true, safe: false, notes: [] });
          try { call('letIn', new Bytes().raw(unhex(place.at)).raw(unhex(place.server.word))); } catch (e) { if (e.later) throw e; place = { ...place, failed: e.message }; }
          continue;
        }
        if (mode === 'try' && !r.locked) { call('key', new Bytes().byte(2)); continue; }
        await new Promise((ok) => { given = ok; say({ online: true, safe: true, notes: [], needs: r.locked || 'new', number: r.number, password: !!r.password }); });
        given = null;
        if (place.chosen) { await askStorage('first'); place = { ...place, chosen: false }; }
        say({ online: true, safe: false, notes: [] });
        continue;
      }
      // Nothing is written before somebody has said that the key is theirs. If they close the window now, it's as if nothing was.
      if (r.found) {
        await new Promise((ok) => { sure = ok; say({ online: true, safe: true, notes: [], needs: 'sure', found: r.found }); });
        sure = null;
        say({ online: true, safe: false, notes: [] });
      }
      how = r.open;
      await keep();
      open = true;
    } catch (e) {
      console.error(e);
      if (e instanceof Refused && !e.later) say({ online: true, safe: false, notes: [e.message], stopped: true });
      else say({ online: false, safe: false, notes: [] });
      await pause(2000);
      await awake();
    }
  }
  look();
  if (place.new) askStorage('in').catch(console.warn);
  keepHere();
  for (;;) {
    await awake();
    let more = false;
    try {
      await lookAtStorage();
      moveThere();
      const now = dirty, r = told('round'), is = told('where');
      place = { ...place, notes: is.at, trouble: is.trouble, why: is.why };
      await lookOn(is.on);
      await keep();
      if (r.new) look();
      say({ online: r.online, safe: r.safe && now === dirty, over: r.over, newer: r.newer, generation: r.generation, number: r.number, sharing: r.sharing, who: r.who, notes: r.notes });
      counts = now;
      if (r.online) {
        for (let n = -1; n !== dirty; ) { n = dirty; await keep(); }
        more = told('beat');
        await keep();
      }
    } catch (e) {
      if (!e.later) { console.error(e); say({ online: true, safe: false, notes: [e.message], stopped: !!broken }); }
    }
    await pause(more ? 0 : AWAY.test(place.at) ? EVERY_AWAY : EVERY);
  }
}
main();
