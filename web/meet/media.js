// The page's side of a meeting: camera, microphone, screen, and the worker that does the rest.
'use strict';
const Meet = {};
Meet.here = document.currentScript.src;

/** What stands behind the # of a link. */
Meet.readLink = (s) => { try { const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); return b.length === 33 && b[0] < 2 ? b : null; } catch { return null; } };

/** What this browser lacks, in words, or nothing. */
Meet.lacks = () => {
  if (!window.isSecureContext || !navigator.mediaDevices) return 'A browser gives out the camera and the microphone only on a page with https.';
  if (!window.VideoEncoder || !window.AudioEncoder || !window.AudioWorkletNode || !HTMLCanvasElement.prototype.transferControlToOffscreen) return 'This browser is too old for meetings. A current Chrome, Edge, Brave, Firefox or Safari works.';
  return '';
};

/**
 * `on` hears: state(s), chat(seat, text), over(why), loud([[seat, loudness]]), seen(seat, stream, shape), ended('camera'|'screen') when the browser took it back.
 * `made` replaces camera and microphone in a test: it gets the AudioContext and gives a MediaStream.
 */
Meet.Media = class {
  constructor({ on, made }) {
    Object.assign(this, { on, made, tracks: {}, loud: 0 });
    this.worker = new Worker(new URL('work.js', Meet.here));
    this.worker.onmessage = ({ data }) => { for (const [k, v] of Object.entries(data)) if (k === 'chat' || k === 'seen') on[k]?.(...v); else on[k]?.(v); };
  }
  put(what, give = []) { this.worker.postMessage(what, give); }
  call(...a) { this.put({ call: a }); }

  /** Only after somebody pressed something. Without a camera it goes on with the voice, and without a microphone by listening. */
  async devices({ mic, cam, micId, camId } = {}) {
    if (this.made) { this.sound ??= new AudioContext({ sampleRate: 48000 }); return this.took(await this.made(this.sound)); }
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(micId && { deviceId: { exact: micId } }) };
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, ...(camId && { deviceId: { exact: camId } }) };
    if (mic) this.took(await navigator.mediaDevices.getUserMedia({ audio }));
    if (cam) this.took(await navigator.mediaDevices.getUserMedia({ video }));
  }
  took(stream) {
    for (const t of stream.getTracks()) {
      const kind = t.kind === 'video' ? 'camera' : 'voice', old = this.tracks[kind];
      this.tracks[kind] = t; old?.stop();
      t.onended = () => { if (this.tracks[kind] === t) { delete this.tracks[kind]; this.on.ended?.(kind); } };
      if (!this.joined) continue;
      if (kind === 'camera') { this.film(t, 'camera'); this.put({ set: { cam: true } }); } else this.listen(t);
    }
  }
  async join({ url, link, lead, name, least }) {
    this.sound ??= new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    await this.sound.resume();
    await this.sound.audioWorklet.addModule(new URL('card.js', Meet.here));
    this.put({ start: { url, link, lead, name, least } });
    const ear = new AudioWorkletNode(this.sound, 'ear', { numberOfInputs: 0, outputChannelCount: [1] }), a = new MessageChannel();
    ear.port.postMessage(a.port1, [a.port1]); this.put({ ear: a.port2 }, [a.port2]); ear.connect(this.sound.destination);
    this.mouth = new AudioWorkletNode(this.sound, 'mouth', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    const b = new MessageChannel(); this.mouth.port.postMessage(b.port1, [b.port1]); this.put({ mouth: b.port2 }, [b.port2]);
    this.joined = true;
    if (this.tracks.voice) this.listen(this.tracks.voice);
    if (this.tracks.camera) this.film(this.tracks.camera, 'camera');
  }
  listen(t) { this.from?.disconnect(); this.from = this.sound.createMediaStreamSource(new MediaStream([t])); this.from.connect(this.mouth); }
  /** Gives the pictures of a track to the worker. Only some browsers can do that directly. */
  film(t, what) {
    if (window.MediaStreamTrackProcessor) { const { readable } = new MediaStreamTrackProcessor({ track: t, maxBufferSize: 1 }); return this.put({ [what]: readable }, [readable]); }
    const v = document.createElement('video'); v.muted = v.playsInline = true; v.srcObject = new MediaStream([t]); v.play().catch(() => {});
    const next = (now) => { if (t.readyState !== 'live') return; try { const f = new VideoFrame(v, { timestamp: Math.round(now * 1000) }); this.put({ [`${what}Frame`]: f }, [f]); } catch { /* there is none yet */ } v.requestVideoFrameCallback(next); };
    v.requestVideoFrameCallback(next);
  }
  mute(yes) { if (this.tracks.voice) this.tracks.voice.enabled = !yes; this.put({ mute: yes }); }
  async camera(on) {
    if (on && !this.tracks.camera) await this.devices({ cam: true });
    else if (!on && this.tracks.camera) { const t = this.tracks.camera; delete this.tracks.camera; t.stop(); }
    this.put({ set: { cam: !!this.tracks.camera } });
  }
  async share(on) {
    if (on) {
      const s = this.madeScreen ? this.madeScreen() : await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: 1920 }, frameRate: { max: 15 } }, audio: false }), t = s.getVideoTracks()[0];
      this.tracks.screen = t; t.contentHint = 'text'; t.onended = () => { if (this.tracks.screen === t) this.share(false); };
      this.film(t, 'screen');
    } else if (this.tracks.screen) { const t = this.tracks.screen; delete this.tracks.screen; t.stop(); this.on.ended?.('screen'); }
    this.put({ set: { screen: !!this.tracks.screen } });
  }
  /** Shows what somebody sends on this canvas, which has to be new. Without one it is no longer shown. */
  show(seat, stream, canvas) { if (!canvas) return this.put({ canvas: [seat, stream, null] }); const c = canvas.transferControlToOffscreen(); this.put({ canvas: [seat, stream, c] }, [c]); }
  leave() {
    this.call('leave'); for (const t of Object.values(this.tracks)) t.stop(); this.tracks = {};
    setTimeout(() => { this.worker.terminate(); this.sound?.close(); }, 400);
  }
};
