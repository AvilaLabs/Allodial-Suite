// What somebody writes is saved after a moment, and a large file less often, since each save is stored whole. Until then it is also
// written down on this computer every few seconds, so that a crash takes no more than those with it. The worker encrypts it.
'use strict';

const DRAFT_AFTER = 5000, DRAFT_EVERY = 3000;

/** Looks after a file that is open. `owes()` says if something isn't saved yet, `bytes()` gives the file as it is on the screen, and
 *  `on()` says which version it goes on from. `says` hears 'owed', 'kept' and 'safe'. */
function keepDrafts(f, { owes, bytes, on, says }) {
  let since = 0, kept = 0, next = 0, busy = null, over = false, last = 'safe';
  const tell = (s) => { if (s !== last) says?.((last = s)); };
  async function write() {
    const t = performance.now();
    try {
      const about = { file: f.id, type: f.type, name: cur(f).name, parent: cur(f).parent, on: on(), at: Date.now() }, b = await bytes();
      if (!b || over) return;
      await real.drafts.put(about, b);
      kept = t;
    } catch (e) { console.warn(e); } // it is saved as always, and this was only on top of it
    // What takes long is done less often, so that nobody notices it.
    finally { next = performance.now() + Math.max(DRAFT_EVERY, 20 * (performance.now() - t)); }
  }
  function look() {
    if (over) return;
    if (!owes()) { since = kept = 0; return tell('safe'); }
    const t = performance.now();
    since ||= t;
    if (real && !busy && t - since > DRAFT_AFTER && t > next) busy = write().finally(() => { busy = null; });
    tell(kept >= since ? 'kept' : 'owed');
  }
  const timer = setInterval(look, 400);
  return {
    look,
    /** Everything up to this moment is saved. */
    saved(t) { if (since && t > since) since = t; look(); },
    end() { over = true; clearInterval(timer); if (real) real.drafts.over(f.id); },
  };
}

/** Puts back what a window left behind when it, the browser or the computer stopped. It becomes a version like any other, and if
 *  another computer went on in between, both are put together as always. */
async function bringDrafts() {
  const back = [];
  for (const d of await real.drafts.left()) {
    try {
      const bytes = await real.drafts.bytes(d), P = PROGRAMS[d.type]?.of, body = P ? holding(P, bytes) : real.withText(new TextDecoder().decode(bytes));
      const f = S.files.get(d.file), more = { body, size: bytes.length, draft: d.key };
      const from = f && (d.on ? f.v.find((v) => v.ver === d.on) : f.v.find((v) => v.ver));
      if (f && from) await change([[f, { ...(cur(f).gone ? home(f) : {}), ...more, ver: null, on: from.ver, goesOn: true }]], 'edited');
      else {
        // It never arrived, or what it was made from is gone for good.
        const id = f ? real.newId() : d.file, made = { id, type: d.type, v: [], sync: { state: 'safe' } }, parent = d.parent && S.files.get(d.parent) && !cur(S.files.get(d.parent)).gone ? d.parent : null;
        S.files.set(id, made);
        await change([[made, { name: freeName(d.name, parent), parent, gone: false, ...more }]], 'added');
      }
      back.push(S.files.get(d.file) || f);
    } catch (e) { console.warn(e); } // it is still there, and tried again the next time
  }
  if (!back.length) return;
  render();
  const name = withoutEnding(cur(back[0]).name);
  toast(back.length === 1 ? `What you last wrote in ${name} is back` : `What you last wrote in ${back.length} files is back`, 'Open', () => view(back[0]));
}
