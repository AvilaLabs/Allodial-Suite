// The open file of Photos: what is in it, what was changed and can be undone, saving, and what other computers write in the meantime.
// Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, M = P.merging;
const DAY = 864e5, UNDOS = 200, KINDS = ['pics', 'albums'];
const name = (d) => JSON.stringify(Object.entries(d.seen).sort());

class Book {
  constructor(file, bytes) {
    Object.assign(this, { file, readonly: !!file.readonly, undos: [], redos: [], hears: {}, me: Math.floor(Date.now() / DAY).toString(36) + F.newId(8), count: 0, dirty: false, typed: false });
    this.doc = F.read(bytes);
    this.had = [this.doc]; // every version that was read or saved here, the oldest first
  }
  on(what, f) { (this.hears[what] ||= []).push(f); }
  tell(what, ...a) { for (const f of this.hears[what] || []) f(...a); }
  pic(id) { return this.doc.pics.get(id) || F.EMPTY(id); }
  album(id) { return this.doc.albums.get(id); }

  // ---- changing ----------------------------------------------------------------------------------------------------------------

  /**
   * Changes something. `to` can have pics and albums (new or changed ones), away (ids of albums that are deleted) and out (folders
   * that are left out), and show (how a slide show looks). Several changes with the same `key`, one after the other, are undone in one step. `act` is something in
   * Drive that belongs to the step, as { undo, redo }.
   */
  change(to, { what = 'the change', key, undo = true, act } = {}) {
    if (this.readonly) return false;
    const old = this.doc, doc = { ...old }, step = { what, key, act, pics: new Map(), albums: new Map(), out: null };
    const put = (kind, id, v) => { const b = old[kind].get(id); if (b === v || (b && v && F.lineOf(b) === F.lineOf(v))) return; if (doc[kind] === old[kind]) doc[kind] = new Map(old[kind]); step[kind].set(id, [b, v]); if (v) doc[kind].set(id, v); else doc[kind].delete(id); };
    for (const p of to.pics || []) put('pics', p.id, F.isPlain(p) ? undefined : p);
    for (const a of to.albums || []) put('albums', a.id, a);
    for (const id of to.away || []) put('albums', id, undefined);
    if (to.out && JSON.stringify(to.out) !== JSON.stringify(old.out)) { doc.out = [...to.out].sort(); step.out = [old.out, doc.out]; }
    const shows = to.show && JSON.stringify(F.show(to.show)) !== JSON.stringify(old.show); if (shows) doc.show = F.show(to.show); // it isn't undone, as it changes nothing about the pictures
    if (shows && !step.pics.size && !step.albums.size && !step.out && !act) { this.set(doc); return true; }
    const real = step.pics.size || step.albums.size || step.out;
    if (!real && !act) return false;
    if (undo) this.remember(step);
    if (real) this.set(doc); else this.tell('changed');
    return true;
  }
  remember(step) {
    const last = this.undos[this.undos.length - 1];
    this.redos = [];
    if (step.key && last?.key === step.key && !step.act) {
      for (const kind of KINDS) for (const [id, [b, a]] of step[kind]) last[kind].set(id, [last[kind].has(id) ? last[kind].get(id)[0] : b, a]);
      if (step.out) last.out = [last.out ? last.out[0] : step.out[0], step.out[1]];
      last.what = step.what;
    } else { this.undos.push(step); if (this.undos.length > UNDOS) this.undos.shift(); }
  }
  set(doc) { this.doc = doc; this.dirty = this.typed = true; this.later(); this.tell('changed'); }

  /** Takes one step back, without touching what others did since. Gives the step that would undo this again. */
  back(step) {
    const now = this.doc, doc = { ...now, pics: new Map(now.pics), albums: new Map(now.albums) }, out = { what: step.what, act: step.act && { undo: step.act.redo, redo: step.act.undo }, pics: new Map(), albums: new Map(), out: null };
    for (const [id, [before, after]] of step.pics) {
      const [b, p, a] = [before, now.pics.get(id), after].map((x) => x || F.EMPTY(id)), to = M.undone('pics', a, p, b);
      if (F.lineOf(to) === F.lineOf(p)) continue;
      out.pics.set(id, [now.pics.get(id), F.isPlain(to) ? undefined : to]);
      if (F.isPlain(to)) doc.pics.delete(id); else doc.pics.set(id, to);
    }
    for (const [id, [before, after]] of step.albums) {
      const a = now.albums.get(id); let to;
      if (!before) to = a && after && F.lineOf(a) !== F.lineOf(after) ? a : undefined; // somebody else put something into an album that is new here
      else if (!a || !after || F.lineOf(a) === F.lineOf(after)) to = before;
      else to = M.undone('albums', after, a, before);
      if (to === a) continue;
      out.albums.set(id, [a, to]);
      if (to) doc.albums.set(id, to); else doc.albums.delete(id);
    }
    if (step.out) { out.out = [now.out, step.out[0]]; doc.out = step.out[0]; }
    this.set(doc);
    return out;
  }
  async undo(from = this.undos, to = this.redos) {
    const s = from.pop();
    if (!s || this.readonly) return null;
    if (s.act) try { await s.act.undo(); } catch (e) { from.push(s); throw e; }
    to.push(this.back(s));
    return { what: s.what };
  }
  redo() { return this.undo(this.redos, this.undos); }

  // ---- saving, and what others write -------------------------------------------------------------------------------------------------

  later() { if (!this.shut) this.timer ||= setTimeout(() => this.save(), Math.max(800, this.file.pause || 0)); }
  /** What was changed since the last time gets a number, so that everybody can tell whether they have it. */
  number() {
    if (!this.typed) return;
    this.typed = false;
    const seen = { ...this.doc.seen, [this.me]: ++this.count }, names = Object.keys(seen).sort();
    for (const n of names.slice(0, Math.max(0, names.length - M.NAMES))) if (n !== this.me) delete seen[n]; // the oldest go first, as a name starts with its day
    this.doc = { ...this.doc, seen };
    this.keep(this.doc);
  }
  /** One after the other. What is saved is only made when it is its turn, as something from elsewhere can be merged until then. */
  save() {
    clearTimeout(this.timer); this.timer = 0;
    if (!this.dirty || this.readonly) return this.saving || Promise.resolve();
    if (this.saving) return this.next ??= this.saving.then(() => { this.next = null; return this.save(); });
    this.dirty = false;
    this.number();
    const bytes = (this.last = F.write(this.doc));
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
    const n = name(doc), i = this.had.findLastIndex((d) => name(d) === n), most = doc.pics.size + doc.albums.size > 2000 ? 60 : 400;
    if (i >= 0) this.had[i] = doc; else this.had.push(doc);
    if (this.had.length > most) this.had = this.had.filter((_, k) => k === 0 || k > most / 2 || k % 8 === 0);
  }
  /** Another computer saved the file. What it says is merged with what is here. */
  changed(bytes) {
    if (this.shut) return;
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (this.last && !M.compare(this.last, bytes)) return;
    let other;
    try { other = F.read(bytes); } catch (e) { this.tell('says', `What another computer saved can’t be read. ${e.message}`); return; }
    this.number();
    const mine = this.doc, doc = this.readonly ? other : M.meet(this.had, mine, other);
    if (doc === mine) { if (!this.readonly && M.compare(F.write(mine), bytes)) { this.dirty = true; this.later(); } return; }
    this.keep(other);
    this.doc = doc;
    if (doc !== other) { this.keep(doc); this.dirty = true; this.later(); }
    this.tell('changed', true);
  }
  /** Takes in all that is in another file of Photos. It can't be undone, as that file goes away. */
  absorb(bytes) { const other = F.read(bytes); this.set({ ...M.docs(F.make(), { ...this.doc, seen: {} }, { ...other, seen: {} }), seen: this.doc.seen }); }
}
P.Book = Book;
})();
