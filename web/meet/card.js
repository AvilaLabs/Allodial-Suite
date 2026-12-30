// What runs beside the sound card: `mouth` passes on what the microphone hears, and `ear` mixes the voices.
'use strict';

registerProcessor('mouth', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(960); this.n = 0; this.port.onmessage = ({ data }) => { this.to = data; }; }
  process([[i]]) {
    if (!i || !this.to) return true;
    for (const x of i) { this.b[this.n++] = x; if (this.n === 960) { this.to.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(960); this.n = 0; } }
    return true;
  }
});

const MS = 48;
/** One voice. It begins with 60 ms ready, and with more when some came too late. Voices that wait too long are played a little faster. */
class Voice {
  constructor() { this.all = []; this.at = 0; this.has = 0; this.ready = 80 * MS; this.plays = false; this.last = -1; this.loud = 0; this.holes = 0; this.waited = 0; }
  push(seq, f) {
    if (!this.has && !this.plays && this.last >= 0 && seq === this.last + 1 && this.ended) { this.ready = Math.min(300 * MS, this.ready + 40 * MS); this.holes++; }
    this.ended = false; this.last = seq; this.all.push(f); this.has += f.length;
    if (this.has > this.ready + 700 * MS) while (this.has > this.ready + 40 * MS) { this.has -= this.all.shift().length - this.at; this.at = 0; }
  }
  mix(out) {
    if (!this.has) return;
    if (!this.plays) { this.waited += out.length; if (this.has < this.ready && this.waited < this.ready) return; this.plays = true; }
    this.waited = 0;
    const step = this.has > this.ready + 80 * MS ? 1.04 : 1;
    for (let i = 0; i < out.length; i++) {
      const b = this.all[0], j = this.at | 0, t = this.at - j, next = j + 1 < b.length ? b[j + 1] : this.all[1]?.[0] ?? b[j], x = b[j] + (next - b[j]) * t;
      out[i] += x; this.loud = Math.max(this.loud, Math.abs(x));
      this.at += step; this.has -= step;
      if (this.at >= b.length) { this.at -= b.length; this.all.shift(); if (!this.all.length) { this.has = this.at = 0; this.plays = false; this.ended = true; return; } }
    }
    this.ready = Math.max(60 * MS, this.ready - out.length * 0.002); // 2 ms less in each second in which all was well
  }
}
registerProcessor('ear', class extends AudioWorkletProcessor {
  constructor() {
    super(); this.voices = new Map(); this.n = 0;
    this.port.onmessage = ({ data }) => { this.from = data; data.onmessage = ({ data: d }) => { if (d.gone != null) return void this.voices.delete(d.gone); let v = this.voices.get(d.seat); if (!v) this.voices.set(d.seat, v = new Voice()); v.push(d.seq, d.f); }; };
  }
  process(_, [[out]]) {
    for (const v of this.voices.values()) v.mix(out);
    for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > 0.9) out[i] = Math.tanh(out[i]); // several at once don't crackle
    this.n += out.length;
    if (this.n >= 4800) { this.n = 0; const l = [...this.voices].map(([s, v]) => { const r = [s, v.loud, v.holes, Math.round(v.ready / MS)]; v.loud = 0; return r; }); if (l.length) this.from?.postMessage({ loud: l }); }
    return true;
  }
});
