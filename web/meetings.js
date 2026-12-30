// Group meetings in Drive: making one, and opening the page for it. That page is Drive's own and not the server's, so the key that leads a
// meeting never goes to a page that somebody else gives out. docs/MEETINGS.md says how a meeting works.
'use strict';

window.Meetings = (() => {
  const LINK = /^(https:\/\/[^\s/]+|http:\/\/127\.0\.0\.1:\d+)\/meet\/#([\w-]{44})$/, open = new Map(); let n = 0;
  const letters = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

  /** Whether this Drive can open the page. The one that only shows how it would be can't. */
  const can = () => !!real;
  /**
   * Opens a meeting at the server. `lead` is what an event keeps, one byte for the kind of link and then the key, in letters. Without it a new one
   * is made. Gives { link, lead }, or null if there is no server for it, and then somebody has been told.
   */
  async function make({ free = false, lead } = {}) {
    if (!Servers.away()) { Servers.sheet('meet'); return null; }
    const old = lead && bytes(lead), r = await real.storage('meet', { free: old ? old[0] === 1 : free, lead: old ? hex(old.subarray(1)) : '' });
    return { link: `${r.page}/meet/#${letters(unhex(r.link))}`, lead: letters(Uint8Array.from([old ? old[0] : +free, ...unhex(r.lead)])) };
  }
  /** The same meeting with the other kind of link. */
  const other = (lead, free) => { const b = bytes(lead); b[0] = +free; return make({ lead: letters(b) }); };
  const isFree = (lead) => bytes(lead)[0] === 1;

  /** Opens the page in a window of its own, which asks for what it needs with the name it was given. The app on a phone hands it over. */
  function show(give) {
    if (Phone) return Phone.meeting(give);
    const name = `meeting-${++n}-${Date.now()}`; open.set(name, give);
    if (!window.open(`/version-${document.documentElement.dataset.version}/meet/`, name)) { open.delete(name); toast('Your browser blocked the window. Allow pop-ups next to the address bar'); }
  }
  function start(lead) {
    if (!Servers.away()) return Servers.sheet('meet');
    let made = null;
    show(async () => { made = await make({ lead: made?.lead || lead }); if (!made) throw new Error('Drive isn’t connected to a server'); const b = bytes(made.lead); return { ...of(made.link), lead: [...b.subarray(1)] }; });
  }
  const of = (link) => { const m = LINK.exec(link); return m && { link: m[2], url: m[1].replace(/^http/, 'ws') + '/meet/line', invite: link, name: Me.name() || '' }; };
  /** Somebody else's meeting. True if it is one. */
  function join(link) { const l = can() && of(link); if (!l) return false; show(async () => l); return true; }
  return { can, make, other, isFree, start, join, given: (name) => open.get(name)?.() };
})();
