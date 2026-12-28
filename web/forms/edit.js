// Every change that can be made to a form, as plain functions that give a new one. Nothing here touches the page.
'use strict';

(() => {
const { newId, listed, used, FAMILY, nameOf, inWords, fits, asks } = Forms;

// ---- the order of things ----------------------------------------------------------------------------------------------------------
// Each thing has a text that says where it stands, so one that moves changes nothing but itself.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** A text that sorts between two others. An empty `a` is the beginning, and `b` can be null for the end. */
function between(a, b) {
  if (b === null && a) { // at the end the letters are counted up, as most forms are written from the top down
    let i = 0; while (a[i] === 'z') i++;
    return a.slice(0, i) + (i < a.length ? DIGITS[DIGITS.indexOf(a[i]) + 1] : 'V');
  }
  let s = '';
  for (let i = 0; ; i++) {
    const x = i < a.length ? DIGITS.indexOf(a[i]) : 0, y = b === null ? 62 : i < b.length ? DIGITS.indexOf(b[i]) : 0;
    if (y - x > 1) return s + DIGITS[(x + y) >> 1];
    s += DIGITS[x];
    if (y > x) b = null;
  }
}
/** Puts the things in `ids` at place `at` among the others. */
function placed(things, ids, at) {
  const others = listed(things).filter(([k]) => !ids.includes(k)), out = { ...things };
  at = Math.max(0, Math.min(at, others.length));
  let a = at > 0 ? others[at - 1][1].order : '';
  const b = at < others.length ? others[at][1].order : null;
  if ((b === null || a < b) && !/0$/.test(b || '')) { for (const k of ids) { a = between(a, b); out[k] = { ...out[k], order: a }; } if (a.length < 300) return out; }
  // Two people put something at the same place, and now it goes between the two. All of them get new places.
  const all = [...others.slice(0, at).map(([k]) => k), ...ids, ...others.slice(at).map(([k]) => k)];
  let o = '1'; for (const k of all) { o = between(o, null); if (out[k].order !== o) out[k] = { ...out[k], order: o }; }
  return out;
}

/** With some fields changed. What is empty or off isn't written down. */
const patched = (o, change) => { const out = { ...o, ...change }; for (const k of Object.keys(change)) if (change[k] === true) out[k] = 1; else if (change[k] === undefined || change[k] === null || change[k] === '' || change[k] === false) delete out[k]; return out; };
const asked = (doc, id) => Object.values(doc.answers).some((a) => id in a.in);
const withItem = (doc, id, o) => ({ ...doc, items: { ...doc.items, [id]: o } });

// ---- the form and its questions ------------------------------------------------------------------------------------------------------

const setForm = (doc, change) => ({ ...doc, form: patched(doc.form, change) });
const setItem = (doc, id, change) => withItem(doc, id, patched(doc.items[id], change));
/** What a new question of a kind begins with. */
function fresh(kind) {
  const some = (...l) => Object.fromEntries(l.map((text, i) => [newId(), patched({ order: 'VWX'[i] }, { text })]));
  return { kind, ...(FAMILY[kind] === 'choice' && { options: some('') }), ...(kind === 'grid' && { rows: some('', ''), cols: some('', '') }) };
}
function addItem(doc, o, at, id = newId()) { return { doc: { ...doc, items: placed({ ...doc.items, [id]: { ...o, order: 'V' } }, [id], at) }, id }; }
/** Where a question stands, counted without those that were taken out. */
const placeOf = (doc, id) => listed(doc.items).findIndex(([k]) => k === id);
function removeItem(doc, id) {
  if (asked(doc, id)) return setItem(doc, id, { gone: 1 });
  const items = { ...doc.items }; delete items[id];
  return { ...doc, items };
}
const bringBack = (doc, id) => { const items = { ...doc.items, [id]: patched(doc.items[id], { gone: null }) }; return { ...doc, items }; };
function copyItem(doc, id) {
  const o = { ...doc.items[id] }, names = {};
  if (o.options) o.options = Object.fromEntries(listed(o.options).map(([k, x]) => [(names[k] = newId()), x]));
  for (const what of ['rows', 'cols']) if (o[what]) o[what] = Object.fromEntries(listed(o[what]).map(([, x]) => [newId(), x]));
  if (o.right) { o.right = o.right.map((r) => names[r] || r); }
  return addItem(doc, o, placeOf(doc, id) + 1);
}
const moveItem = (doc, id, at) => ({ ...doc, items: placed(doc.items, [id], at) });
/** A section and all that is in it. */
function block(doc, id) { const l = listed(doc.items), i = l.findIndex(([k]) => k === id); let j = i + 1; while (j < l.length && l[j][1].kind !== 'section') j++; return l.slice(i, j).map(([k]) => k); }
function moveSection(doc, id, by) {
  const ids = block(doc, id), rest = listed(doc.items).filter(([k]) => !ids.includes(k)), at = placeOf(doc, id), heads = rest.map(([, o], i) => (o.kind === 'section' ? i : -1)).filter((i) => i >= 0);
  const to = by < 0 ? heads.filter((i) => i < at).pop() : heads.filter((i) => i > at)[0] ?? (heads.includes(at) ? rest.length : undefined);
  return to === undefined ? doc : { ...doc, items: placed(doc.items, ids, to) };
}
function removeSection(doc, id) { let d = doc; for (const k of block(doc, id)) d = removeItem(d, k); return d; }
/**
 * Another kind of question. If there are answers that wouldn't fit it, the question becomes a new one, and the old one is taken out
 * together with its answers, which can still be seen.
 */
function changeKind(doc, id, kind) {
  const o = doc.items[id], base = fresh(kind), next = patched({ ...base, ...o, kind }, o.right && FAMILY[o.kind] !== FAMILY[kind] ? { right: null, points: null } : {});
  if (o.kind === kind) return { doc, id };
  if (FAMILY[kind] === 'choice' && o.right && kind !== 'choices') next.right = o.right.slice(0, 1);
  for (const what of ['options', 'rows', 'cols']) if (base[what] && !listed(next[what]).length) next[what] = { ...next[what], ...base[what] };
  if (FAMILY[o.kind] === FAMILY[kind] || !asked(doc, id)) return { doc: withItem(doc, id, next), id };
  const at = placeOf(doc, id);
  return addItem(removeItem(doc, id), next, at);
}

// ---- options, rows and columns -----------------------------------------------------------------------------------------------------------

const setIn = (doc, id, what, k, change) => setItem(doc, id, { [what]: { ...doc.items[id][what], [k]: patched(doc.items[id][what][k], change) } });
/** Puts in one for each text. */
function addIn(doc, id, what, at, texts = ['']) {
  const ids = texts.map(() => newId()), all = { ...doc.items[id][what] };
  ids.forEach((k, i) => { all[k] = patched({ order: 'V' }, { text: texts[i] }); });
  return { doc: setItem(doc, id, { [what]: placed(all, ids, at) }), ids };
}
function removeIn(doc, id, what, k) {
  const o = doc.items[id], all = { ...o[what] }, is = used(doc).get(id)?.has(k);
  if (is) all[k] = { ...all[k], gone: 1 }; else delete all[k];
  const right = o.right?.filter((r) => r !== k);
  return setItem(doc, id, { [what]: all, ...(o.right && what === 'options' && { right: right.length ? right : null }) });
}
const moveIn = (doc, id, what, k, at) => setItem(doc, id, { [what]: placed(doc.items[id][what], [k], at) });

// ---- pictures ------------------------------------------------------------------------------------------------------------------------------

function addPicture(doc, type, data) { const id = Forms.derive('picture', type, data.length, data.slice(0, 3000), data.slice(-3000)); return { doc: { ...doc, pictures: { ...doc.pictures, [id]: [type, data] } }, id }; }

// ---- answers ---------------------------------------------------------------------------------------------------------------------------------

/** What of somebody's answers has a place in the form as it is now, and what doesn't. `names` are the texts from the file. */
function fitted(doc, values, asked = {}) {
  const taken = {}, left = {}, notes = [];
  for (const q of Object.keys(values).sort()) {
    const o = doc.items[q], v = values[q], was = asked[q], title = o?.title || was?.title || 'A question that isn’t here';
    if (!o || !asks(o) || !fits(o, v)) {
      const words = inWords({}, v, ', ', was);
      left[q] = [title, words]; notes.push({ title, text: words, why: o && asks(o) ? 'kind' : 'gone' }); continue;
    }
    const miss = [], has = (what, k) => { if (o[what]?.[k]) return true; miss.push(was?.[what]?.[k] || 'something that isn’t there'); return false; };
    let one = v;
    if (Array.isArray(v)) one = v.filter((x) => typeof x !== 'string' || has('options', x));
    else if (typeof v === 'object') { one = {}; for (const r of Object.keys(v)) { if (!has('rows', r)) continue; const l = v[r].filter((c) => has('cols', c)); if (l.length) one[r] = l; } }
    if (typeof one !== 'object' || (Array.isArray(one) ? one.length : Object.keys(one).length)) taken[q] = one;
    if (miss.length) { left[q] = [title, miss.join(', ')]; notes.push({ title, text: miss.join(', '), why: 'option' }); }
    if (o.gone) notes.push({ title, text: inWords(o, one), why: 'out' });
    for (const what of ['options', 'rows', 'cols']) for (const [k, t] of Object.entries(was?.[what] || {})) if (o[what]?.[k] && nameOf(o, what, k) !== t) notes.push({ title, text: `“${t}” is now called “${nameOf(o, what, k)}”`, why: 'name' });
  }
  return { taken, left, notes };
}
/** Takes in one file with answers. `what` says what became of it: new, again, changed, deleted or other. */
function takeAnswer(doc, file, { force = false } = {}) {
  if (file.form !== doc.id) return { doc, what: 'other' };
  if (doc.gone[file.id] && !force) return { doc, what: 'deleted' };
  const { taken, left, notes } = fitted(doc, file.in, file.asked), was = doc.answers[file.id];
  const one = { at: file.at, in: taken, how: 'file', ...(Object.keys(left).length && { left }) };
  // Somebody can change their answers and send them again. The same ones only count again if more of them fit by now.
  const many = (a) => Object.keys(a?.left || {}).length;
  if (was && (was.at > one.at || (was.at === one.at && many(was) <= many(one)))) return { doc, what: 'again' };
  const gone = { ...doc.gone }; delete gone[file.id];
  return { doc: { ...doc, gone, answers: { ...doc.answers, [file.id]: one } }, what: was ? 'changed' : 'new', notes };
}
/** Something that was filled in on this computer. */
const addAnswer = (doc, values, at, id = newId(16)) => ({ ...doc, answers: { ...doc.answers, [id]: { at, in: values } } });
function removeAnswers(doc, ids) { const answers = { ...doc.answers }, gone = { ...doc.gone }; for (const k of ids) if (answers[k]) { delete answers[k]; gone[k] = 1; } return { ...doc, answers, gone }; }

Forms.edit = { between, placed, setForm, setItem, fresh, addItem, placeOf, removeItem, bringBack, copyItem, moveItem, moveSection, removeSection, block, changeKind, setIn, addIn, removeIn, moveIn, addPicture, fitted, takeAnswer, addAnswer, removeAnswers, asked };
})();
