// A measuring tape for time. You pull it past a fixed needle. The last hours are wide and the months are
// narrow, because it is usually the last hours that somebody wants back.
'use strict';

function makeTape({ events, steps = [...new Set(events)].sort((a, b) => a - b).map((e) => [e, e]), from, label, onmove }) {
  const now = Date.now(), K = 210, SOFT = Math.min(2 * HOUR, (now - from) / 12); // young files get a tape in minutes
  const x = (t) => K * Math.log(1 + Math.max(0, now - t) / SOFT);
  const t = (px) => now - SOFT * (Math.exp(Math.max(0, px) / K) - 1);
  const end = x(from);
  let at = 0, sure = null, speed = 0, frame = 0, width = 0;

  const canvas = h('canvas');
  const el = h('div', { class: 'tape', role: 'slider', tabindex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': Math.round(end) },
    canvas, h('div', { class: 'needle' }));

  const marks = [];
  const add = (time, tall, text) => time < now - 1 && time >= from && marks.push({ x: x(time), tall, text });
  if (now - from < 6 * HOUR) for (const m of [1, 2, 5, 10, 20, 30]) add(now - m * MINUTE, 0.42, m === 30 || now - from < 2 * HOUR ? `${m} min` : '');
  for (let i = 1; i <= 5; i++) add(now - i * HOUR, 0.42, i === 1 ? '1 hour' : i === 3 ? '3 hours' : '');
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  for (let i = 0; i < 100; i++) {
    const d = new Date(midnight); d.setDate(d.getDate() - i);
    const first = d.getDate() === 1, monday = d.getDay() === 1;
    const text = i < 6 ? d.toLocaleDateString(LANG, { weekday: 'short' }) : first ? d.toLocaleDateString(LANG, { month: 'long' }) : monday ? d.toLocaleDateString(LANG, { day: 'numeric', month: 'short' }) : '';
    add(d.getTime(), first && i > 5 ? 0.9 : monday || i < 6 ? 0.55 : 0.28, text);
  }
  const moments = [...new Set(events)].filter((e) => e >= from).sort((a, b) => a - b);

  // The months are written first, then whatever still fits between them. It is settled once, so the
  // words stay on the tape while it moves.
  let labels = null;
  function settle(c) {
    labels = new Set();
    const taken = [];
    for (const m of [...marks].filter((m) => m.text).sort((a, b) => (b.tall > 0.7) - (a.tall > 0.7) || a.x - b.x)) {
      const right = m.x - 5 - c.measureText(m.text).width - 8; // time runs to the left, words to the right
      if (taken.some(([a, b]) => right < b && m.x > a)) continue;
      taken.push([right, m.x]);
      labels.add(m);
    }
  }

  function draw() {
    const ratio = devicePixelRatio || 1, H = 62;
    width = el.clientWidth;
    if (canvas.width !== Math.round(width * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = H * ratio;
      canvas.style.height = H + 'px';
    }
    const c = canvas.getContext('2d'), mid = width / 2, X = (px) => mid + at - px;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, width, H);
    const look = getComputedStyle(canvas), left = Math.max(-20, X(end + 40)), right = Math.min(width + 20, X(0) + 10);
    c.fillStyle = look.borderTopColor;
    c.beginPath(); c.roundRect(left, 0, right - left, H, 12); c.fill();
    c.font = '12px Inter, sans-serif'; c.textBaseline = 'alphabetic';
    if (!labels) settle(c);
    for (const m of marks) {
      const px = X(m.x);
      if (px < -80 || px > width + 80) continue;
      c.fillStyle = look.caretColor;
      c.fillRect(Math.round(px), 0, m.tall > 0.7 ? 2 : 1, m.tall * 30);
      c.fillStyle = look.color;
      if (labels.has(m)) c.fillText(m.text, px + 5, 25);
    }
    for (const e of moments) {
      const px = X(x(e));
      if (px < -4 || px > width + 4) continue;
      c.fillStyle = look.color;
      c.beginPath(); c.arc(px, 45, 3, 0, 7); c.fill();
    }
  }

  const here = () => sure ?? (at < 1 ? Infinity : t(at));
  /** `exact` is given when it stops at one change, which can be too close to the next to tell by the distance. */
  function set(px, quiet, exact = null) {
    sure = exact;
    at = Math.min(end, Math.max(0, px));
    draw();
    const time = here();
    el.setAttribute('aria-valuenow', Math.round(at));
    el.setAttribute('aria-valuetext', time === Infinity ? 'Now' : words.moment(time));
    if (!quiet) onmove(time);
  }
  const stop = () => cancelAnimationFrame(frame);
  function glide(to, exact) {
    stop();
    if (still()) return set(to, false, exact);
    const a = at, begin = performance.now(), long = Math.min(520, 180 + Math.abs(to - a) * 0.5);
    const step = (n) => {
      const p = Math.min(1, (n - begin) / long);
      set(a + (to - a) * (1 - (1 - p) ** 3), false, p === 1 ? exact : null);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }
  function roll() {
    speed *= 0.94;
    if (Math.abs(speed) < 0.15) return;
    set(at + speed);
    if (at > 0 && at < end) frame = requestAnimationFrame(roll);
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    stop();
    el.setPointerCapture(e.pointerId);
    let last = e.clientX, moved = 0;
    speed = 0;
    const move = (m) => {
      const d = m.clientX - last;
      last = m.clientX; moved += Math.abs(d); speed = speed * 0.5 + d * 0.5;
      set(at + d);
    };
    const up = (u) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (moved < 4 && u.type === 'pointerup') glide(at + width / 2 - (u.clientX - el.getBoundingClientRect().left));
      else if (!still()) frame = requestAnimationFrame(roll);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
  el.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // only sideways, up and down belongs to the page
    e.preventDefault(); stop();
    set(at - e.deltaX);
  }, { passive: false });

  /** Takes back one more step, or puts the next one in place again. `steps` has when each begins and ends. */
  function step(back) {
    const time = here(), i = steps.findLastIndex((s) => s[0] <= time);
    let to = i < 0 ? from : steps[i][0] - 1;
    if (!back) {
      const next = i < 0 || time >= steps[i][1] ? i + 1 : i;
      to = next + 1 < steps.length ? steps[next][1] : Infinity;
    }
    glide(to === Infinity ? 0 : x(to), to);
  }
  el.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: () => step(true), ArrowRight: () => step(false), Home: () => glide(end), End: () => glide(0) }[e.key];
    if (k) { e.preventDefault(); e.stopPropagation(); k(); }
  });
  const watch = new ResizeObserver(draw);
  watch.observe(el);
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener('change', draw);
  document.fonts?.load('12px Inter').then(() => { labels = null; draw(); });
  return { el, step, to: (time) => glide(x(time)), set: (time) => set(x(time), true), end: () => { stop(); watch.disconnect(); scheme.removeEventListener('change', draw); } };
}
