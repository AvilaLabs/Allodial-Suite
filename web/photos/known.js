// What is known about a picture, in words, and what can be changed about it: the caption, the date, and what somebody edited.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, D = P.dates, { HOW } = P, { mark, button, dialog } = P.ui, { size } = P.given;

const SOURCE = { [HOW.picture]: 'From the picture', [HOW.video]: 'From the clock of the video, shown as it was here', [HOW.name]: 'From the name of the file, as the picture has no date', [HOW.file]: 'This is when it came into Drive. The picture has no date', 5: 'You set this date' };
const degrees = (n, a, b) => `${Math.abs(n).toFixed(5)}° ${n < 0 ? b : a}`;
const second = (s) => (s >= 0.4 ? `${+s.toFixed(1)} s` : `1/${Math.round(1 / s)} s`);
const zoneSaid = (z) => (z === null || z === undefined ? '' : ` (UTC${z < 0 ? '−' : '+'}${Math.floor(Math.abs(z) / 60)}${z % 60 ? `:${String(Math.abs(z) % 60).padStart(2, '0')}` : ''})`);

/** The panel beside a picture. `r` is what the file says, as soon as it was read. */
function known(app, it, r) {
  const { book } = app, p = book.pic(it.id), f = it.fact, ro = app.readonly;
  const row = (name, first, ...more) => h('div', { class: 'alp-fact' }, mark(name), h('div', {}, h('div', { class: 'alp-first' }, first), more.filter(Boolean).map((m) => (m instanceof Node ? m : h('small', {}, m)))));
  const note = h('textarea', { class: 'alp-note', rows: '1', placeholder: ro ? 'No caption' : 'Add a caption', 'aria-label': 'Caption', readonly: ro, maxlength: String(F.LIMIT.note) });
  note.value = p.note;
  const fit = () => { note.style.height = 'auto'; note.style.height = `${note.scrollHeight + 2}px`; };
  note.addEventListener('input', () => { fit(); book.change({ pics: [F.pic({ ...book.pic(it.id), note: note.value })] }, { what: 'the caption', key: `note ${it.id}` }); });
  note.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); note.closest('.alp-view')?.focus({ preventScroll: true }); } e.stopPropagation(); });
  requestAnimationFrame(fit);
  const el = h('div', { class: 'alp-known' }, h('h2', {}, 'Details'), note);

  el.append(row('date', D.said.full(it.t), it.day ? '' : D.said.time(it.t) + (it.how === HOW.picture ? zoneSaid(f?.zone) : ''), SOURCE[it.how] || '', !ro && button('Change', () => dateDialog(app, [it.id]), 'quiet alp-small')));
  if (p.also) el.append(h('div', { class: 'alp-also' }, h('p', {}, `Another computer set ${p.also.map((d) => D.said.date(D.fromText(d))).join(' and ')}.`), !ro && h('div', {}, p.also.map((d) => button(`Use ${D.said.date(D.fromText(d))}`, () => book.change({ pics: [F.pic({ ...book.pic(it.id), when: d, also: undefined })] }, { what: 'the date' }), 'quiet alp-small')), button('Keep mine', () => book.change({ pics: [F.pic({ ...book.pic(it.id), also: undefined })] }, { what: 'the date' }), 'quiet alp-small'))));
  const shot = r && [r.f && `f/${+r.f.toFixed(1)}`, r.exposure && second(r.exposure), r.focal && `${+r.focal.toFixed(1)} mm`, r.iso && `ISO ${r.iso}`].filter(Boolean).join('   ');
  if (f?.camera || shot) el.append(row('camera', f?.camera || 'Camera', shot, r?.lens));
  const mp = f?.w && f?.h ? `${f.w} × ${f.h}` : '';
  el.append(row(it.video ? 'video' : 'file', it.name, [mp, mp && !it.video && `${(f.w * f.h / 1e6).toFixed(1).replace('.0', '')} MP`, f?.long && D.said.long(f.long), size(it.size)].filter(Boolean).join('   '), it.dirs.length ? app.drive.folderName(it.dirs.at(-1)) : 'Not in a folder'));
  if (it.lat !== null) {
    const near = P.finding.near(it.lat, it.lon), said = `${degrees(it.lat, 'N', 'S')}, ${degrees(it.lon, 'E', 'W')}`;
    el.append(row('place', near ? P.finding.placeFull(near) : 'Far from any town in the list', said, near && 'The nearest town in a small list that comes with Photos'));
  }
  const inside = [...book.doc.albums.values()].filter((a) => a.pics.has(it.id));
  if (inside.length) el.append(row('albums', h('span', { class: 'alp-links' }, inside.map((a) => h('button', { type: 'button', onclick: () => app.go(`album:${a.id}`) }, a.name || 'Album')))));
  if (it.hide) el.append(row('archive', 'Archived', 'It isn’t in the timeline. It is still in Drive and in your albums.'));
  if (p.was) {
    const there = app.drive.versions(it.id).some((v) => v.is === p.was);
    el.append(row('edit', 'Edited', there ? `The original is an older version of this file. ${app.staysFor()}` : 'The original isn’t in Drive any more, as old versions go after a while.', there && !ro && button('Go back to the original', () => app.original(it.id), 'quiet alp-small')));
  }
  return el;
}

/** Another date for one picture, or for several, which keep the time between them. */
function dateDialog(app, ids) {
  const list = ids.map((id) => app.lib.items.get(id)).filter(Boolean).sort((a, b) => a.t - b.t), one = list.length === 1, it = list[0]; if (!it) return;
  const day = h('input', { type: 'date', class: 'alp-in', 'aria-label': 'Date', min: '0100-01-01', max: '9999-12-31', value: D.toText(it.t, true) }), time = h('input', { type: 'time', class: 'alp-in', step: '1', 'aria-label': 'Time', value: it.day ? '' : D.toText(it.t).slice(11) }), says = h('p', { class: 'alp-says', role: 'alert' });
  const ok = () => {
    const to = F.when(time.value ? `${day.value}T${time.value.length === 5 ? `${time.value}:00` : time.value}` : day.value);
    if (!to) { says.textContent = 'This isn’t a date.'; day.focus(); return; }
    const by = D.fromText(to) - (time.value ? it.t : Math.floor(it.t / D.DAY) * D.DAY);
    app.change({ pics: list.map((x) => F.pic({ ...app.book.pic(x.id), when: one ? to : D.toText(x.t + by, x.day), also: undefined })) }, 'the date', one ? 'The date is changed' : `${P.given.count(list.length, 'date')} changed`);
    box.close();
  };
  const own = list.some((x) => app.book.pic(x.id).when), box = dialog(one ? 'Date and time' : `Date of ${list.length} pictures`, h('div', {}, h('p', {}, one ? 'The clock where the picture was taken. Without a time it counts as the beginning of the day. The file itself stays as it is.' : 'This is for the first of them. The others move by the same time, so the time between them stays. The files themselves stay as they are.'), h('div', { class: 'alp-two' }, day, time), says),
    [own && button(one ? 'Use the date of the file' : 'Use the dates of the files', () => { app.change({ pics: list.map((x) => F.pic({ ...app.book.pic(x.id), when: undefined, also: undefined })) }, 'the date', 'The date is the one of the file again'); box.close(); }), button('Cancel', () => box.close()), button('Change', ok, 'solid')].filter(Boolean));
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); ok(); } });
}
Object.assign(P, { known, dateDialog });
})();
