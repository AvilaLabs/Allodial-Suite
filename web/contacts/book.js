// An open address book: what is in it, what was changed and can be undone, saving, and what other computers write in the meantime.
// Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, M = C.merging;
const KEPT = 30, DAY = 864e5, UNDOS = 200; // days that somebody who was deleted stays

const HEAD = ['sort', 'came', 'apart'];
const name = (d) => JSON.stringify(Object.entries(d.seen).sort());

class Book {
  constructor(file, bytes) {
    Object.assign(this, { file, readonly: !!file.readonly, undos: [], redos: [], hears: {}, me: Math.floor(Date.now() / DAY).toString(36) + F.newId(8), count: 0, dirty: false, typed: false });
    this.doc = F.read(bytes);
    this.had = [this.doc]; // every version that was read or saved here, the oldest first
  }
  on(what, f) { (this.hears[what] ||= []).push(f); }
  tell(what, ...a) { for (const f of this.hears[what] || []) f(...a); }
  /** Somebody by their id. In a list where they are more than once a + and a number follow it. */
  get(id) { return this.doc.people.get(id.split('+')[0]); }

  // ---- changing ----------------------------------------------------------------------------------------------------------------

  /**
   * Changes something. `to` can have people (new or changed ones), away (ids that are taken out for good), labels (a Map), sort, apart
   * and came. Several changes with the same `key`, one after the other, are undone in one step.
   */
  change(to, { what = 'the change', key, undo = true } = {}) {
    if (this.readonly) return false;
    const old = this.doc, people = new Map(old.people), step = { what, key, people: new Map(), labels: new Map(), head: {} };
    const put = (id, p) => { const b = old.people.get(id); if (b === p) return; step.people.set(id, [b, p]); if (p) people.set(id, p); else people.delete(id); };
    for (const p of to.people || []) { const b = old.people.get(p.id); if (!b || F.lineOf(b) !== F.lineOf(p)) put(p.id, p); }
    for (const id of to.away || []) put(id, undefined);
    let doc = { ...old, people };
    if (to.labels) {
      for (const id of new Set([...old.labels.keys(), ...to.labels.keys()])) { const [a, b] = [old.labels.get(id), to.labels.get(id)]; if (JSON.stringify(a) !== JSON.stringify(b)) step.labels.set(id, [a, b]); }
      doc.labels = new Map(to.labels);
      if ([...step.labels.values()].some((x) => !x[1])) for (const p of people.values()) if (p.labels.some((l) => !doc.labels.has(l))) put(p.id, F.with(p, { labels: p.labels.filter((l) => doc.labels.has(l)) }));
    }
    for (const k of HEAD) if (k in to && JSON.stringify(to[k]) !== JSON.stringify(old[k])) { step.head[k] = [old[k], to[k]]; doc[k] = to[k]; }
    if (!step.people.size && !step.labels.size && !Object.keys(step.head).length) return false;
    doc = F.tidy(doc);
    if (undo) this.remember(step);
    this.set(doc, [...step.people.keys()]);
    return true;
  }
  remember(step) {
    const last = this.undos[this.undos.length - 1];
    this.redos = [];
    if (step.key && last?.key === step.key) {
      for (const part of ['people', 'labels']) for (const [id, [b, a]] of step[part]) last[part].set(id, [last[part].has(id) ? last[part].get(id)[0] : b, a]);
      for (const [k, [b, a]] of Object.entries(step.head)) last.head[k] = [last.head[k] ? last.head[k][0] : b, a];
      last.what = step.what;
    } else { this.undos.push(step); if (this.undos.length > UNDOS) this.undos.shift(); }
  }
  set(doc, ids) { this.doc = doc; this.dirty = this.typed = true; this.later(); this.tell('changed', ids); }

  /** Takes one step back, without touching what others wrote since. Gives the step that would undo this again. */
  back(step) {
    const now = this.doc, people = new Map(now.people), labels = new Map(now.labels), doc = { ...now, people, labels }, out = { what: step.what, people: new Map(), labels: new Map(), head: {} };
    for (const [id, [before, after]] of step.people) {
      const p = people.get(id); let to;
      if (!before) to = p && after && F.lineOf(p) !== F.lineOf(after) ? p : undefined; // somebody else wrote something into a person who is new here
      else if (!p || !after || p === after || F.lineOf(p) === F.lineOf(after)) to = before;
      else to = M.undone(after, p, before);
      if (to === p) continue;
      out.people.set(id, [p, to]); if (to) people.set(id, to); else people.delete(id);
    }
    for (const [id, [before]] of step.labels) { const l = labels.get(id); out.labels.set(id, [l, before]); if (before) labels.set(id, before); else labels.delete(id); }
    for (const [k, [before]] of Object.entries(step.head)) { out.head[k] = [now[k], before]; doc[k] = before; }
    F.tidy(doc);
    this.set(doc, [...out.people.keys()]);
    return out;
  }
  undo() { const s = this.undos.pop(); if (!s || this.readonly) return null; const r = this.back(s); this.redos.push(r); return { what: s.what, ids: [...s.people.keys()] }; }
  redo() { const s = this.redos.pop(); if (!s || this.readonly) return null; const r = this.back(s); this.undos.push(r); return { what: s.what, ids: [...s.people.keys()] }; }
  /** Takes back everything that was changed under one key, as if it had never been. */
  revert(key) { const i = this.undos.findLastIndex((s) => s.key === key); if (i < 0) return false; const [s] = this.undos.splice(i, 1); this.back(s); return true; }
  /** The next change with this key is a step of its own. */
  settle() { const s = this.undos[this.undos.length - 1]; if (s) s.key = undefined; }

  // ---- saving, and what others write -------------------------------------------------------------------------------------------------

  later() { if (!this.shut) this.timer ||= setTimeout(() => this.save(), Math.max(800, this.file.pause || 0)); }
  /** What was changed since the last time gets a number, so that everybody can tell whether they have it. */
  number() {
    if (!this.typed) return;
    this.typed = false;
    const seen = { ...this.doc.seen, [this.me]: ++this.count }, names = Object.keys(seen).sort(), old = Date.now() - KEPT * DAY;
    for (const n of names.slice(0, Math.max(0, names.length - M.NAMES))) if (n !== this.me) delete seen[n]; // the oldest go first, as a name starts with its day
    this.doc = { ...this.doc, seen };
    const over = [...this.doc.people.values()].filter((p) => p.gone && p.gone < old);
    if (over.length) { this.doc.people = new Map(this.doc.people); for (const p of over) this.doc.people.delete(p.id); F.tidy(this.doc); }
    this.keep(this.doc);
  }
  /** One after the other. What is saved is only made when it is its turn, as something from elsewhere can be merged until then. */
  save() {
    clearTimeout(this.timer); this.timer = 0;
    if (!this.dirty || this.readonly) return this.saving || Promise.resolve();
    if (this.saving) return this.next ??= this.saving.then(() => { this.next = null; return this.save(); });
    this.dirty = false;
    this.number();
    const bytes = F.write(this.doc);
    this.last = bytes;
    return this.saving = (async () => {
      try { await this.file.save(bytes); this.failed = false; } catch (e) {
        if (!this.failed) this.tell('says', `It couldn’t be saved. ${e?.message || ''}`.trim());
        this.failed = this.dirty = true;
        if (!this.shut) this.timer ||= setTimeout(() => this.save(), 4000);
      }
      this.saving = null;
      if (!this.failed) this.tell('saved');
    })();
  }
  /** If it can't be saved it stays open, as nothing else has what was typed. */
  async close() {
    while (this.saving || (this.dirty && !this.readonly)) {
      await this.save();
      if (this.failed) throw new Error('It couldn’t be saved. It is tried again in a moment.');
    }
    this.shut = true;
    clearTimeout(this.timer);
  }
  get unsaved() { return !this.readonly && (this.dirty || !!this.saving); }
  /** The file as it is on the screen, for the draft. It isn't saved with that. */
  bytes() { if (this.readonly) return null; this.number(); return F.write(this.doc); }
  /** Old versions are kept because one of them is what the next one from elsewhere was made from. */
  keep(doc) {
    const n = name(doc), i = this.had.findLastIndex((d) => name(d) === n), most = doc.people.size > 1000 ? 60 : 400;
    if (i >= 0) this.had[i] = doc; else this.had.push(doc);
    if (this.had.length > most) this.had = this.had.filter((_, k) => k === 0 || k > most / 2 || k % 8 === 0);
  }
  /** Another computer saved the file. What it says is merged with what is here. */
  changed(bytes) {
    if (this.shut) return;
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (this.last && !M.compare(this.last, bytes)) return;
    let other;
    try { other = this.alike(F.read(bytes)); } catch (e) { this.tell('says', `What another computer saved can’t be read. ${e.message}`); return; }
    this.number();
    const mine = this.doc, doc = this.readonly ? other : M.meet(this.had, mine, other);
    if (doc === mine) { if (!this.readonly && M.compare(F.write(mine), bytes)) { this.dirty = true; this.later(); } return; }
    this.keep(other);
    this.doc = doc;
    if (doc !== other) { this.keep(doc); this.dirty = true; this.later(); }
    this.tell('changed', [...new Set([...mine.people.keys(), ...doc.people.keys()])].filter((id) => mine.people.get(id) !== doc.people.get(id)), true);
  }
  /** People who are the same as the ones here become the ones here, so nothing is put in order or drawn again. */
  alike(other) { const mine = this.doc.people; for (const [id, p] of other.people) { const m = mine.get(id); if (m && F.lineOf(m) === F.lineOf(p)) other.people.set(id, m); } return other; }
}
C.Book = Book;
C.KEPT = KEPT;
})();
