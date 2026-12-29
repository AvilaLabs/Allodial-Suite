// The camera of `Scan`: an element with the live picture that says what codes it sees. The camera runs only while somebody can see the element,
// and its light goes out in the same moment it can't be seen, for whatever reason. A picture goes to the worker beside it, or nowhere, and is
// gone after it was looked at. docs/PROGRAMS.md says how a program uses this.
'use strict';

(() => {
const HERE = document.currentScript.src;
const WORDS = {
  none: 'No camera was found on this device.',
  busy: 'The camera is in use by another program. Close that program and try again.',
  refused: 'The camera isn’t allowed here. Allow it in the settings of your browser or device, and try again.',
  unable: 'This page can’t use a camera.',
  lost: 'The camera stopped. Check that it is still connected and try again.',
};
const KIND = { NotFoundError: 'none', DevicesNotFoundError: 'none', OverconstrainedError: 'none', NotReadableError: 'busy', TrackStartError: 'busy', AbortError: 'busy', NotAllowedError: 'refused', PermissionDeniedError: 'refused' };
const PAUSE = 50, LONG = 4000, WIDEST = 1600; // milliseconds between two looks, how long one may take, and the longest side of a picture that is looked at
const end = (stream) => { for (const t of stream.getTracks()) t.stop(); };
let chosen = null; // the camera that was switched to, until the page is gone

class Camera extends HTMLElement {
  #on = null; // what belongs to the running camera: { stream, worker, … }. Whoever comes back from waiting and finds another one here is too late
  #over = false; #last = ''; #tell = {}; #video; #swap; #canvas; #sync = () => this.#check(); #size = new ResizeObserver(this.#sync);

  fill(tell) {
    this.#tell = tell; this.className = 'scan-view';
    this.#video = h('video', { class: 'scan-video', playsinline: true, 'aria-label': 'The picture of your camera' }); this.#video.muted = true;
    this.#swap = h('button', { type: 'button', class: 'scan-swap', title: 'Use another camera', 'aria-label': 'Use another camera', hidden: true, onclick: () => this.#other(), html: svg(20, `<path ${line} d="M16.500 9A6.700 6.700 0 0 0 4.600 6.200M3.500 11a6.700 6.700 0 0 0 11.900 2.800M4.200 3v3.500h3.500M15.800 17v-3.500h-3.500"/>`) });
    this.append(h('p', { class: 'scan-wait' }, 'Waiting for the camera…'), this.#video, h('span', { class: 'scan-frame', html: '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M2 20V8a6 6 0 0 1 6-6h12M80 2h12a6 6 0 0 1 6 6v12M98 80v12a6 6 0 0 1-6 6H80M20 98H8a6 6 0 0 1-6-6V80"/></svg>' }), this.#swap);
  }
  connectedCallback() { document.addEventListener('visibilitychange', this.#sync); addEventListener('pagehide', this.#sync); this.#size.observe(this); this.#check(); }
  disconnectedCallback() { document.removeEventListener('visibilitychange', this.#sync); removeEventListener('pagehide', this.#sync); this.#size.disconnect(); this.#last = ''; this.#off(); }
  /** Turns the camera off for good. */
  stop() { this.#over = true; this.#last = ''; this.#off(); }

  #check(e) {
    // The size is nothing in a dialog that was closed and in a part that is hidden.
    const seen = this.isConnected && document.visibilityState === 'visible' && e?.type !== 'pagehide' && this.getClientRects().length > 0;
    if (!seen || this.#over) this.#off(); else if (!this.#on) this.#start();
  }
  #off() {
    const on = this.#on; this.#on = null; if (!on) return;
    if (on.stream) end(on.stream);
    on.worker?.terminate(); clearTimeout(on.timer);
    this.#video.srcObject = null; this.classList.remove('scan-live', 'scan-read');
    if (this.#canvas) this.#canvas.width = this.#canvas.height = 0; // the last picture goes too
    this.#canvas = null;
  }
  #fail(kind) { this.stop(); this.classList.add('scan-off'); this.#tell.onfail?.(WORDS[kind], kind); }

  async #start() {
    const on = (this.#on = {}), late = () => this.#on !== on, media = navigator.mediaDevices;
    if (!media?.getUserMedia) { await null; if (!late()) this.#fail('unable'); return; }
    const ask = (which) => media.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...which } });
    const usual = { facingMode: { ideal: matchMedia('(pointer: coarse)').matches ? 'environment' : 'user' } };
    let stream;
    try { stream = await ask(chosen || usual).catch((e) => { if (!chosen || late() || e.name === 'NotAllowedError') throw e; chosen = null; return ask(usual); }); } catch (e) { if (!late()) this.#fail(KIND[e.name] || 'unable'); return; }
    if (late()) { end(stream); return; }
    on.stream = stream;
    const track = stream.getVideoTracks()[0]; if (!track) { this.#fail('none'); return; }
    track.addEventListener('ended', () => { if (!late()) this.#fail('lost'); });
    const { facingMode, deviceId } = track.getSettings?.() || {}; on.faces = facingMode; on.id = deviceId;
    this.classList.toggle('scan-mirror', facingMode ? facingMode !== 'environment' : !/\b(back|rear|environment)\b/i.test(track.label));
    this.#video.srcObject = stream; this.#video.play().catch(() => {});
    try { if (track.getCapabilities?.().focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); } catch { /* it stays as it is */ }
    this.#hire(on); this.#look(on);
    const all = await media.enumerateDevices().catch(() => []); if (late()) return;
    on.all = all.filter((d) => d.kind === 'videoinput'); this.#swap.hidden = on.all.length < 2;
  }
  /** The next camera. A phone has several at the back, and there the two sides take turns. */
  #other() {
    const on = this.#on; if (!on?.all) return;
    if (on.faces === 'user' || on.faces === 'environment') { const to = on.faces === 'user' ? 'environment' : 'user'; if (matchMedia('(pointer: coarse)').matches) { chosen = { facingMode: { ideal: to } }; this.#off(); this.#check(); return; } }
    const next = on.all[(on.all.findIndex((d) => d.deviceId === on.id) + 1) % on.all.length];
    chosen = { deviceId: { exact: next.deviceId } }; this.#off(); this.#check();
  }

  /** The worker that reads. Without one, the page does it, less often. */
  #hire(on) {
    on.worker?.terminate(); on.sent = 0;
    try {
      on.worker = new Worker(new URL('scan-reader.js', HERE));
      on.worker.onmessage = ({ data }) => { on.sent = 0; this.#seen(on, data); };
      on.worker.onerror = (e) => { e.preventDefault(); on.worker?.terminate(); on.worker = null; on.sent = 0; };
    } catch { on.worker = null; }
  }
  #look(on) {
    if (this.#on !== on) return;
    const v = this.#video, now = performance.now(); let pause = PAUSE;
    if (on.sent && now - on.sent > LONG) this.#hire(on);
    if (!on.sent && v.readyState >= 2 && v.videoWidth && v.currentTime !== on.time) {
      on.time = v.currentTime; this.classList.add('scan-live');
      const less = Math.min(1, WIDEST / Math.max(v.videoWidth, v.videoHeight)), w = Math.round(v.videoWidth * less), high = Math.round(v.videoHeight * less);
      const c = (this.#canvas ??= document.createElement('canvas')); if (c.width !== w || c.height !== high) { c.width = w; c.height = high; }
      const pen = c.getContext('2d', { willReadFrequently: true }); pen.drawImage(v, 0, 0, w, high);
      const { data } = pen.getImageData(0, 0, w, high);
      if (on.worker) { on.sent = now; on.worker.postMessage({ w, h: high, data: data.buffer }, [data.buffer]); } else { pause = 250; this.#seen(on, Scan.read(Scan.gray(data), w, high)); }
    }
    if (this.#on === on) on.timer = setTimeout(() => this.#look(on), pause);
  }
  #seen(on, bytes) {
    if (this.#on !== on) return;
    this.classList.toggle('scan-read', !!bytes); if (!bytes) return;
    const name = String.fromCharCode(...bytes.subarray(0, 4000)); if (name === this.#last) return;
    this.#last = name; this.#tell.onread?.(bytes);
  }
}
customElements.define('scan-camera', Camera);

/** The live picture of a camera. `onread(bytes)` is called for each code that isn't the same as the one before, and `onfail(words, kind)` once
    if there is no picture. It starts when it is put into the page. */
Scan.camera = (tell = {}) => { const e = document.createElement('scan-camera'); e.fill(tell); return e; };
})();
