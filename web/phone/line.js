// Carries files between the page and the app, a piece at a time, so that a large one is never in memory as a whole.
'use strict';
importScripts('send.js');

const PIECE = 1 << 20;
const said = async (r) => { if (!r.ok) throw new Error(new TextDecoder().decode(await r.arrayBuffer())); };
const does = {
  /** Something that came from another app, or from the camera. */
  async take({ id }) {
    const r = await fetch(`/given/${id}`);
    if (!r.ok) throw new Error('It can’t be read.');
    return r.blob();
  },
  /** To where somebody wants to have it. */
  async give({ id, blob }) {
    try {
      for (let at = 0; at < blob.size; at += PIECE) await said(await fetch(`/taken/${id}`, { method: 'POST', body: new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()) }));
    } catch (e) { await fetch(`/taken/${id}/off`, { method: 'POST', body: new Uint8Array() }).catch(() => {}); throw e; }
    await said(await fetch(`/taken/${id}/done`, { method: 'POST', body: new Uint8Array() }));
  },
};
self.onmessage = async ({ data: { n, does: what, ...m } }) => {
  try { postMessage({ n, ok: await does[what](m) }); } catch (e) { postMessage({ n, why: e.message }); }
};
