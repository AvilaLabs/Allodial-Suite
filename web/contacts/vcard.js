// vCards 2.1, 3.0 and 4.0, as they really come from phones and mail programs, in and out. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, S = C.finding;

// ---- from bytes to lines ----------------------------------------------------------------------------------------------

/** One letter for each byte, as a card can have several ways to write letters in it. */
function raw(bytes) { const out = []; for (let i = 0; i < bytes.length; i += 32768) out.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 32768))); return out.join(''); }
const back = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function decode(s, charset) {
  if (/^[\x00-\x7f]*$/.test(s) && !/^(?:iso-2022|utf-16|utf-7|hz)/i.test(charset || '')) return s;
  const b = back(s);
  if (charset) try { return new TextDecoder(charset.trim(), { fatal: true }).decode(b); } catch { /* it says something that isn't so */ }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
const quoted = (s) => s.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
function whole(bytes) {
  const [a, b] = bytes, wide = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : b === 0 && a ? 'utf-16le' : a === 0 && b ? 'utf-16be' : null;
  if (wide) bytes = new TextEncoder().encode(new TextDecoder(wide).decode(bytes));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
  const s = raw(bytes);
  return s.includes('\n') ? s : s.replace(/\r/g, '\n');
}
/** Where a sign stands that isn't between quotes. */
function outside(s, sign, from = 0) { let q = false; for (let i = from; i < s.length; i++) { const c = s[i]; if (c === '"') q = !q; else if (c === sign && !q) return i; } return -1; }
function cut(s, sign) { const out = []; let at = 0; for (;;) { const i = outside(s, sign, at); if (i < 0) { out.push(s.slice(at)); return out; } out.push(s.slice(at, i)); at = i + 1; } }

/** `NAME;PARAMETER=x:value` as { group, name, params, value }, or null. */
function property(s, version) {
  let colon = outside(s, ':');
  if (colon < 0) colon = s.indexOf(':'); // a quote that never ends
  if (colon < 1) return null;
  const [head, ...list] = cut(s.slice(0, colon), ';'), m = /^(?:([\w-]+)\.)?([\w-]+)\s*$/.exec(head.trim());
  if (!m) return null;
  const params = {}, put = (k, v) => { (params[k] ??= []).push(v); };
  for (const x of list) {
    const eq = /^\s*([\w-]+)\s*=/.exec(x);
    if (!eq || /^X-CUSTOM\(/i.test(x)) { const v = x.trim(); if (v) put(/^(?:quoted-printable|base64|b|8bit|7bit)$/i.test(v) ? 'ENCODING' : /^(?:inline|url|content-id|cid)$/i.test(v) ? 'VALUE' : 'TYPE', v); continue; }
    const k = eq[1].toUpperCase(), v = x.slice(eq[0].length).trim();
    for (const p of k === 'TYPE' ? v.replace(/^"([^"]*)"$/, '$1').split(',') : [v.replace(/^"([^"]*)"$/, '$1')]) if (p.trim() || k !== 'TYPE') put(k, (version >= 3 ? p.replace(/\^(n|'|\^)/g, (_, c) => ({ n: '\n', "'": '"', '^': '^' })[c]) : p).trim());
  }
  let value = s.slice(colon + 1);
  const how = (params.ENCODING?.[0] || '').toLowerCase(), charset = params.CHARSET?.[0], base64 = how === 'b' || how === 'base64', qp = how === 'quoted-printable';
  if (qp) value = quoted(value);
  value = base64 ? value.replace(/\s+/g, '') : decode(value, charset);
  for (const k in params) params[k] = params[k].map((v) => custom(v) ?? decode(v));
  delete params.CHARSET; if (qp || /bit$/.test(how)) delete params.ENCODING;
  return { group: m[1]?.toLowerCase(), name: m[2].toUpperCase(), params, value, base64, plain: qp || version < 3 };
}
/** The way in which Android writes a label of its own into a 2.1 card. */
function custom(v) { const m = /^X-CUSTOM\((.*)\)$/is.exec(v); if (!m) return null; const l = m[1].split(','), last = l.filter((x) => !/^(?:charset|encoding)=/i.test(x)).join(','); return `x-${decode(/quoted-printable/i.test(m[1]) ? quoted(last) : last, /charset=([\w-]+)/i.exec(m[1])?.[1])}`; }

/** Cuts a file into cards: { cards: [{ version, props, line }], problems: [{ line, why }] } */
function cards(bytes) {
  const s = whole(bytes), out = [], problems = [], stack = [];
  let now = null, line = '', from = 0, n = 0, at = 0, soft = false, base64 = false;
  const flush = () => {
    if (!line) return;
    const l = line, where = from; line = ''; soft = base64 = false;
    const word = /^\s*(?:[\w-]+\.)?(BEGIN|END)\s*:\s*VCARD\s*$/i.exec(l)?.[1].toUpperCase();
    if (word === 'BEGIN') { const c = { version: 3, props: [], line: where, inside: now }; if (now) stack.push(now); now = c; return; }
    if (word === 'END') { if (now) { if (now.inside) (now.inside.agents ??= []).push(now); else out.push(now); now = stack.pop() || null; } return; }
    if (!l.trim()) return;
    const p = now && property(l, now.version);
    if (!p) { if (now || /\S/.test(l)) problems.push({ line: where, card: now, why: now ? 'can’t be read' : 'isn’t in a card' }); return; }
    if (p.name === 'VERSION') { now.version = parseFloat(p.value) || 3; return; }
    if (now.props.length < 5000) now.props.push({ ...p, line: where });
  };
  while (at <= s.length) {
    let end = s.indexOf('\n', at); if (end < 0) end = s.length;
    const l = s.slice(at, s[end - 1] === '\r' ? end - 1 : end); at = end + 1; n++;
    if (soft) { line = line.slice(0, -1) + l; soft = l.endsWith('='); continue; }
    if (line && (l[0] === ' ' || l[0] === '\t')) { line += now?.version < 3 && !base64 ? l : l.slice(1); soft = isSoft(line); continue; }
    if (base64 && l && /^[A-Za-z0-9+/=]+$/.test(l)) { line += l; continue; } // some don't move the lines of a picture in
    flush();
    line = l; from = n;
    const head = l.slice(0, 400); base64 = /;\s*(?:ENCODING=)?(?:b|base64)\s*[;:]/i.test(head); soft = isSoft(l);
  }
  flush();
  if (now) { while (stack.length) now = stack.shift(); if (now.props.length) { out.push(now); problems.push({ line: now.line, card: now, why: 'is cut off before its end, and what was there of it came in' }); } }
  return { cards: out, problems };
}
const isSoft = (l) => l.endsWith('=') && /^[^:]*QUOTED-PRINTABLE/i.test(l);

// ---- what the lines mean ------------------------------------------------------------------------------------------------

const unescape = (s) => s.replace(/\\([nN\\;,:"])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
/** Parts between signs that have no backslash in front. */
function split(s, sign) { const out = []; let now = ''; for (let i = 0; i < s.length; i++) { if (s[i] === '\\' && i + 1 < s.length) { now += s[i] + s[++i]; continue; } if (s[i] === sign) { out.push(now); now = ''; } else now += s[i]; } out.push(now); return out; }
const KEEP_OUT = new Set(['VERSION', 'REV', 'PRODID', 'MAILER', 'X-ABLABEL', 'X-ABADR', 'BEGIN', 'END', 'X-PRODID', 'X-IMAGETYPE', 'X-SHARED-PHOTO-DISPLAY-PREF', 'PROFILE']);
const CHATS = { 'X-AIM': 'AIM', 'X-ICQ': 'ICQ', 'X-JABBER': 'Jabber', 'X-MSN': 'MSN', 'X-YAHOO': 'Yahoo', 'X-SKYPE': 'Skype', 'X-SKYPE-USERNAME': 'Skype', 'X-GOOGLE-TALK': 'Google Talk', 'X-GTALK': 'Google Talk', 'X-QQ': 'QQ', 'X-GADUGADU': 'Gadu-Gadu', 'X-GROUPWISE': 'GroupWise', 'X-TWITTER': 'Twitter', 'X-MATRIX': 'Matrix', 'X-TELEGRAM': 'Telegram', 'X-SIP': 'SIP' };
const SCHEMES = { xmpp: 'Jabber', skype: 'Skype', aim: 'AIM', icq: 'ICQ', msnim: 'MSN', ymsgr: 'Yahoo', sip: 'SIP', matrix: 'Matrix', tg: 'Telegram', gtalk: 'Google Talk', qq: 'QQ', signal: 'Signal', whatsapp: 'WhatsApp', threema: 'Threema', nostr: 'Nostr' };
const RELATIONS = ['', 'assistant', 'brother', 'child', 'partner', 'father', 'friend', 'manager', 'mother', 'parent', 'partner', 'referred by', 'relative', 'sister', 'spouse'];
const RELATED = new Set(['spouse', 'child', 'parent', 'sibling', 'friend', 'kin', 'contact', 'acquaintance', 'colleague', 'co-worker', 'neighbor', 'co-resident', 'met', 'muse', 'crush', 'date', 'sweetheart', 'emergency', 'agent', 'assistant', 'manager', 'partner', 'mother', 'father', 'sister', 'brother', 'relative']);
const KIN = new Set(['spouse', 'child', 'parent', 'sibling', 'friend', 'kin', 'contact', 'acquaintance', 'colleague', 'co-worker', 'neighbor', 'co-resident']); // those that the standard has
const APPLE = { homepage: 'home page', homefax: 'home fax', workfax: 'work fax', otherfax: 'other fax', referredby: 'referred by', 'domestic partner': 'partner' };
/** Apple writes _$!<HomeFAX>!$_ for the labels it has itself. */
function label(s) { const m = /^_\$!<(.*)>!\$_$/.exec(s.trim()); if (!m) return s.trim(); const l = m[1].toLowerCase(); return APPLE[l] || l; }
const SILENT = new Set(['pref', 'voice', 'internet', 'x400', 'msg', 'text', 'textphone', 'video', 'intl', 'dom', 'postal', 'parcel', 'uri', 'x-internet', 'jpeg', 'png', 'gif', 'isdn', 'modem', 'bbs', 'x-voice']);
/** The label of a number or address by its types. */
function typed(p, kind) {
  const t = new Set((p.params.TYPE || []).map((x) => x.toLowerCase())), own = [...(p.params.TYPE || [])].filter((x) => !SILENT.has(x.toLowerCase()) && !/^(?:home|work|cell|mobile|fax|pager|main|car|other|iphone)$/i.test(x)).map((x) => x.replace(/^x-/i, ''))[0], at = t.has('work') ? 'work' : t.has('home') ? 'home' : '';
  if (kind === 'tel') {
    if (t.has('fax')) return at ? `${at} fax` : 'fax';
    if (t.has('cell') || t.has('mobile') || t.has('iphone')) return at === 'work' ? 'work mobile' : 'mobile';
    if (t.has('pager')) return 'pager'; if (t.has('main') && !at) return 'main'; if (t.has('car')) return 'car';
  }
  return own ? own : at || (t.has('other') ? 'other' : '');
}
/** Dates come as 1990-05-03, 19900503, --0503, 1990-05-03T00:00:00Z and more. Anything else stays the text it was. */
function dateFrom(s, omit) {
  const t = s.trim(), m = /^(\d{4}|--?)-?(\d\d)(?:-?(\d\d))?(?:[T ].*)?$/.exec(t) || /^(\d{4})()()$/.exec(t);
  if (m) { const y = /^\d/.test(m[1]) && m[1] !== '1604' && m[1] !== omit && m[1] !== '0000' ? +m[1] : undefined, v = F.dateText({ y, m: +m[2] || undefined, d: +m[3] || undefined }); if (F.dateOf(v)) return v; }
  return t;
}
function base64(s) { try { return typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(s.replace(/[^A-Za-z0-9+/]/g, '').replace(/(.{1,3})$/, (x, l, at) => ((at + l.length) % 4 === 1 ? l.slice(0, -1) : l))) : back(atob(s.replace(/[^A-Za-z0-9+/]/g, '').replace(/^((?:.{4})*).$/, '$1'))); } catch { return null; } }
function kindOf(b) { return b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 ? 'image/gif' : b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 ? 'image/webp' : null; }

const say = (v) => (/[:;,]/.test(v) ? `"${v}"` : v);
/** A line that nothing is known about, in a form that can be written into any version. */
function kept(p, name) {
  const params = Object.entries(p.params).map(([k, l]) => `;${k}=${say(l.map((v) => v.replace(/"/g, "'").replace(/[\r\n]+/g, ' ')).join(','))}`).join('');
  return `${p.name}${params}${name ? `;X-LABEL=${say(name.replace(/"/g, "'"))}` : ''}:${p.plain ? p.value.replace(/\r?\n/g, '\\n') : p.value.replace(/[\r\n]+/g, ' ')}`;
}

/** One card as what F.person takes, with the names of its labels and pictures that aren't made small yet. */
function meaning(card, tell) {
  const o = { name: {}, vcard: [], labels: [] }, by = new Map(), notes = [], pics = [], orgs = [], titles = [], v2 = card.version < 3, props = card.props;
  let fn = '', n = null, star = false, sorted = '', company = false, group = null, uid = '';
  const members = [], add = (kind, l, v, more) => { (o[kind] ??= []).push({ ...F.item(kind, l, v, more), first: more?.first }); };
  for (const p of props) if (p.group && (p.name === 'X-ABLABEL' || p.name === 'X-ABADR')) by.set(`${p.group} ${p.name}`, unescape(p.value));
  const text = (p) => (p.plain ? p.value.replace(/\\([;,\\])/g, '$1') : unescape(p.value)), parts = (p) => split(p.value, ';').map((s) => (p.plain ? s.replace(/\\([;,\\])/g, '$1') : unescape(s)).trim());
  const pref = (p) => p.params.TYPE?.some((t) => /^pref$/i.test(t)) || p.params.PREF?.[0] === '1';
  const lab = (p, kind) => { const own = p.group && by.get(`${p.group} X-ABLABEL`); return own ? label(own) : p.params['X-LABEL']?.[0] || p.params.LABEL?.[0] && kind !== 'addr' && p.params.LABEL[0] || typed(p, kind); };
  for (const p of props) {
    const { name } = p, v = p.value;
    if (KEEP_OUT.has(name)) continue;
    if (!v.trim() && name !== 'N') continue;
    if (name === 'FN') { fn ||= text(p).trim(); continue; }
    if (name === 'N') { const l = split(v, ';').map((s, i) => { const u = (x) => (p.plain ? x.replace(/\\([;,\\])/g, '$1') : unescape(x)).trim(); return v2 ? u(s) : split(s, ',').map(u).filter(Boolean).join(i > 2 ? ', ' : ' '); }); n ??= { last: l[0], first: l[1], middle: l[2], prefix: l[3], suffix: l[4] }; continue; }
    if (name === 'NICKNAME' || name === 'X-NICKNAME') { o.name.nick = [...new Set([o.name.nick, ...split(v, ',').map((s) => unescape(s).trim())].filter(Boolean))].join(', '); continue; }
    if (name === 'X-PHONETIC-FIRST-NAME') { o.name.firstSound = text(p); continue; }
    if (name === 'X-PHONETIC-LAST-NAME') { o.name.lastSound = text(p); continue; }
    if (name === 'X-PHONETIC-MIDDLE-NAME') { o.name.middleSound = text(p); continue; }
    if (name === 'X-ALLODIAL-ALSO') { (o.also ??= []).push([p.params['X-LABEL']?.[0], text(p)]); continue; }
    if (name === 'X-ALLODIAL-FIELD') { add('own', p.params['X-LABEL']?.[0] || '', text(p)); continue; }
    if (name === 'X-ABSHOWAS') { company = /company/i.test(v); continue; }
    if (name === 'TEL') { add('tel', lab(p, 'tel'), text(p).replace(/^tel:/i, '').trim(), { first: pref(p) }); continue; }
    if (name === 'EMAIL') { add('mail', lab(p, 'mail'), text(p).replace(/^mailto:/i, '').trim(), { first: pref(p) }); continue; }
    if (name === 'ADR') {
      const l = parts(p), a = { box: l[0], more: l[1], street: l[2], city: l[3], region: l[4], code: l[5], country: l[6] };
      if (!Object.values(a).some(Boolean)) { if (p.params.LABEL) a.street = p.params.LABEL[0].replace(/\\n/gi, '\n'); else continue; }
      const cc = p.group && by.get(`${p.group} X-ABADR`) || p.params.CC?.[0]; if (cc) a.cc = cc.toLowerCase();
      add('addr', lab(p, 'addr'), a, { first: pref(p) }); continue;
    }
    if (name === 'LABEL') { if (!props.some((x) => x.name === 'ADR' && x.value.replace(/;/g, '').trim())) add('addr', typed(p, 'addr'), { street: text(p) }); else { const has = S.fold(props.filter((x) => x.name === 'ADR').map((x) => x.value).join(' ')); if (!S.fold(text(p)).split(/[\s,;]+/).every((w) => has.includes(w))) o.vcard.push(kept(p)); } continue; }
    if (name === 'URL') { add('web', lab(p, 'web').replace(/^home$/, 'home page'), text(p).trim(), { first: pref(p) }); continue; }
    if (name === 'IMPP') { const m = /^([a-z][\w+.-]*):(?:goim\?screenname=|sendim\?|chat\?)?(.*)$/is.exec(text(p).trim()), s = p.params['X-SERVICE-TYPE']?.[0] || p.params['SERVICE-TYPE']?.[0] || (m && SCHEMES[m[1].toLowerCase()]) || lab(p, 'chat') || (m && m[1]) || ''; let h = m ? m[2] : text(p); try { h = decodeURIComponent(h); } catch { /* it stays as it was */ } add('chat', s === 'XMPP' ? 'Jabber' : s, h.replace(/^\/\//, ''), { first: pref(p) }); continue; }
    if (CHATS[name]) { add('chat', CHATS[name], text(p).trim()); continue; }
    if (name === 'X-SOCIALPROFILE' || name === 'SOCIALPROFILE') { const own = p.group && by.get(`${p.group} X-ABLABEL`), s = p.params['SERVICE-TYPE']?.[0] || (own && label(own)) || p.params.TYPE?.find((t) => !/^(pref|home|work)$/i.test(t)) || ''; add('chat', C.LABELS.chat.find((c) => c.toLowerCase() === s.toLowerCase()) || s && s[0].toUpperCase() + s.slice(1), p.params['X-USER']?.[0] || text(p).replace(/^x-apple:/i, '')); continue; }
    if (name === 'BDAY') { add('date', 'birthday', dateFrom(text(p), p.params['X-APPLE-OMIT-YEAR']?.[0])); continue; }
    if (/^(?:X-(?:EVOLUTION-|MS-|KADDRESSBOOK-X-)?)?ANNIVERSARY$/.test(name)) { add('date', 'anniversary', dateFrom(text(p), p.params['X-APPLE-OMIT-YEAR']?.[0])); continue; }
    if (name === 'X-ABDATE') { add('date', lab(p, 'date'), dateFrom(text(p), p.params['X-APPLE-OMIT-YEAR']?.[0])); continue; }
    if (name === 'X-ABRELATEDNAMES') { add('rel', lab(p, 'rel'), text(p)); continue; }
    if (name === 'RELATED' && !/^(?:urn|https?):/i.test(v)) { const t = (p.params.TYPE || []).map((x) => x.toLowerCase()); add('rel', (p.group && by.has(`${p.group} X-ABLABEL`) && lab(p, 'rel')) || t.find((x) => RELATED.has(x)) || '', text(p)); continue; }
    { const m = /^X-(?:EVOLUTION-|MS-|KADDRESSBOOK-X-)?(SPOUSE|MANAGER|ASSISTANT|CHILD)(?:S?NAME)?$/.exec(name); if (m) { add('rel', m[1].toLowerCase(), text(p)); continue; } }
    if (name === 'ORG') { const l = parts(p); if (l.some(Boolean)) orgs.push({ g: p.group, company: l[0], department: l.slice(1).filter(Boolean).join(', '), first: pref(p) }); continue; }
    if (name === 'X-PHONETIC-ORG') { o.orgSound = text(p); continue; }
    if (name === 'TITLE') { titles.push({ g: p.group, title: text(p).trim() }); continue; }
    if (name === 'ROLE' && !props.some((x) => x.name === 'TITLE')) { titles.push({ g: p.group, title: text(p).trim() }); continue; }
    if (name === 'NOTE') { notes.push(text(p).replace(/\r\n?/g, '\n').trim()); continue; }
    if (name === 'CATEGORIES' || name === 'X-CATEGORIES') { for (const s of split(v, ',')) { const c = unescape(s).trim(); if (/^(?:\* ?)?starred$/i.test(c)) star = true; else if (c && !/^(?:\* ?)?my ?contacts$/i.test(c)) o.labels.push(c); } continue; }
    if (name === 'PHOTO') {
      const data = /^data:([\w/+.-]*)(?:;[^,]*)?;base64,(.*)$/is.exec(v), b = p.base64 ? base64(v) : data ? base64(data[2]) : null;
      if (b && kindOf(b)) pics.push({ type: kindOf(b), data: b });
      else if (!p.base64 && !data && /^https?:/i.test(v.trim())) { o.vcard.push(kept(p)); tell('link', p); } else tell('picture', p);
      continue;
    }
    if (name === 'X-ANDROID-CUSTOM') {
      const l = split(v, ';').map((s) => unescape(s).trim()), what = l[0].split('/').pop();
      if (what === 'nickname') { o.name.nick = [...new Set([...(o.name.nick || '').split(', '), l[1]].filter(Boolean))].join(', '); continue; }
      if (what === 'contact_event') { add('date', l[2] === '3' ? 'birthday' : l[2] === '1' ? 'anniversary' : l[2] === '0' && l[3] ? l[3] : 'other', dateFrom(l[1])); continue; }
      if (what === 'relation') { add('rel', l[2] === '0' ? l[3] || '' : RELATIONS[+l[2]] || '', l[1]); continue; }
    }
    if (name === 'KIND' || name === 'X-ADDRESSBOOKSERVER-KIND') { if (/^group$/i.test(v.trim())) group = true; else if (!/^(individual|org)$/i.test(v.trim())) o.vcard.push(kept(p)); continue; }
    if (name === 'MEMBER' || name === 'X-ADDRESSBOOKSERVER-MEMBER') { members.push(v.trim().replace(/^urn:uuid:/i, '').toLowerCase()); continue; }
    if (name === 'UID') uid = v.trim().replace(/^urn:uuid:/i, '').toLowerCase();
    if (name === 'SORT-STRING') sorted = text(p);
    if (name === 'AGENT' && /BEGIN:VCARD/i.test(v)) { const a = /\\nFN[^:]*:(.*?)(?:\\n|$)/i.exec(v)?.[1]; if (a) { add('rel', 'assistant', unescape(unescape(a))); continue; } }
    const line = kept(p, p.group && by.get(`${p.group} X-ABLABEL`) && label(by.get(`${p.group} X-ABLABEL`)));
    if (line.length > F.LIMIT.raw) tell('large', p); else o.vcard.push(line);
  }
  for (const a of card.agents || []) { const m = meaning(a, () => {}); add('rel', 'assistant', F.nameOf(F.person(m.o)) || 'assistant'); }
  if (group) return { group: fn || n?.last || n?.first || '', members };
  for (const [i, t] of titles.entries()) { const at = (t.g && orgs.find((x) => x.g === t.g)) || (orgs[i] && !orgs[i].title && orgs[i]); if (at) at.title = t.title; else orgs.push(t); }
  if (orgs[0] && o.orgSound) orgs[0].sound = o.orgSound;
  delete o.orgSound;
  for (const { first, g: _, ...w } of orgs) add('work', '', w, { first });
  for (const kind of F.KINDS) if (o[kind]) { o[kind] = [...o[kind].filter((x) => x.first), ...o[kind].filter((x) => !x.first)]; for (const x of o[kind]) delete x.first; } // who is preferred stands first
  for (const k of ['last', 'first', 'middle', 'prefix', 'suffix']) if (n?.[k]) o.name[k] = n[k];
  const has = o.name.first || o.name.last || o.name.middle, firm = orgs[0]?.company, words = (s) => S.fold(s).split(/[\s,.]+/).filter(Boolean);
  if (!has && fn && fn !== firm && !(o.mail?.[0]?.value === fn) && !(o.tel?.[0]?.value === fn) && fn !== o.name.nick) Object.assign(o.name, n?.prefix ? { first: fn } : F.splitName(fn), F.composed(F.splitName(fn)) === fn || /,/.test(fn) ? {} : { as: fn });
  else if (has && fn) {
    const n1 = o.name, all = words([n1.prefix, n1.first, n1.middle, n1.last, n1.suffix, n1.nick, firm].filter(Boolean).join(' '));
    if (F.composed(n1) !== fn) {
      const turned = F.composed({ ...n1, order: 'last' }), core = (x) => words(F.composed({ ...x, prefix: '', suffix: '' })).join(' ');
      if (n1.last && n1.first && (turned === fn || core({ ...n1, order: 'last' }) === words(fn).join(' ')) && core({ ...n1, order: 'first' }) !== words(fn).join(' ')) { if (!F.familyFirst(n1)) n1.order = 'last'; } else if (F.familyFirst(n1) && F.composed({ ...n1, order: 'first' }) === fn) n1.order = 'first'; else if (!words(fn).every((w) => all.includes(w))) n1.as = fn;
    }
  }
  if (company && firm && has) o.name.as = firm;
  if (sorted && /[^\x00-\x7f]/.test(n?.last || '') && !o.name.lastSound && F.isEast(n.last)) { o.name.lastSound = sorted; o.vcard = o.vcard.filter((l) => !l.startsWith('SORT-STRING')); }
  if (star) o.star = 1;
  o.note = notes.filter(Boolean).join('\n\n');
  return { o, pics, uid, fn };
}

/**
 * Reads a file of cards: { people: [{ person, labels }], problems: [text], links }. `small(picture)` makes pictures small and
 * gives null for one that it can't read.
 */
async function read(bytes, { small = async (p) => (p.data.length < 150000 ? p : null) } = {}) {
  const { cards: list, problems } = cards(bytes), out = [], groups = [], left = new Map(), uids = new Map(), count = { empty: 0, links: 0, pictures: 0, large: 0 };
  if (!list.length && !problems.some((p) => p.card)) throw new Error('There are no contacts in this file.');
  const at = new Map();
  for (const c of list.slice(0, F.LIMIT.people)) {
    const m = meaning(c, (what, p) => { if (what === 'link') count.links++; else if (what === 'picture') count.pictures++; else count.large++; void p; });
    if ('group' in m) { groups.push(m); continue; }
    const pics = [];
    for (const p of m.pics) { const s = await small(p); if (s) pics.push(s); else count.pictures++; }
    const person = F.person({ ...m.o, pics, labels: [] });
    if (!F.nameOf(person) && !person.note && !person.addr.length && !person.pics.length) { count.empty++; continue; }
    const x = { person, labels: m.o.labels, line: c.line };
    out.push(x); at.set(c, x); if (m.uid) uids.set(m.uid, x);
  }
  for (const g of groups) if (g.group) for (const id of g.members) uids.get(id)?.labels.push(g.group);
  const said = [];
  for (const p of problems) { const who = p.card && at.get(p.card), name = who && F.nameOf(who.person); left.set(p.why, [...(left.get(p.why) || []), [p.line, name]]); }
  for (const [why, l] of left) { const cut = why.startsWith('is cut'); said.push(cut ? `The last card, from line ${l[0][0]}, ${why}.` : `${l.length === 1 ? `Line ${l[0][0]}${l[0][1] ? `, in the card of ${l[0][1]},` : ''}` : `${l.length} lines, the first of them line ${l[0][0]}${l[0][1] ? ` in the card of ${l[0][1]}` : ''},`} ${l.length === 1 ? why : why.replace(/^isn’t/, 'aren’t')}.`); }
  if (list.length > F.LIMIT.people) said.push(`${list.length - F.LIMIT.people} cards are more than one address book can hold.`);
  if (count.empty) said.push(`${count.empty === 1 ? 'One card was' : `${count.empty} cards were`} empty.`);
  if (count.pictures) said.push(`${count.pictures === 1 ? 'One picture' : `${count.pictures} pictures`} couldn’t be read.`);
  if (count.links) said.push(`${count.links === 1 ? 'One picture is' : `${count.links} pictures are`} only a link to the net. The link is kept, and nothing was fetched.`);
  if (count.large) said.push(`${count.large === 1 ? 'One field was' : `${count.large} fields were`} too large to keep.`);
  return { people: out, problems: said, all: list.length - groups.length };
}

// ---- writing --------------------------------------------------------------------------------------------------------------------

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const coder = new TextEncoder();
/** No line is longer than 75 bytes, and no letter is cut in two. */
function folded(s) {
  if (s.length <= 75 && /^[\x00-\x7f]*$/.test(s)) return s;
  const out = []; let now = '', n = 0;
  if (/^[\x00-\x7f]*$/.test(s)) { out.push(s.slice(0, 75)); for (let i = 75; i < s.length; i += 74) out.push(s.slice(i, i + 74)); return out.join('\r\n '); }
  for (const c of s) { const k = coder.encode(c).length; if (n + k > (out.length ? 74 : 75)) { out.push(now); now = ''; n = 0; } now += c; n += k; }
  out.push(now);
  return out.join('\r\n ');
}
const TEL = { mobile: ['CELL'], home: ['HOME', 'VOICE'], work: ['WORK', 'VOICE'], main: ['MAIN'], 'work mobile': ['WORK', 'CELL'], 'home fax': ['HOME', 'FAX'], 'work fax': ['WORK', 'FAX'], fax: ['FAX'], pager: ['PAGER'], car: ['CAR'], other: ['OTHER'], '': ['VOICE'] };
const PLACE = { home: ['HOME'], work: ['WORK'], other: ['OTHER'], '': [] };
const toBase64 = (b) => { if (typeof b.toBase64 === 'function') return b.toBase64(); return btoa(raw(b)); };
function safeUri(s) { return encodeURI(s).replace(/[#?;,]/g, encodeURIComponent); }

/** One person as a card. `few` leaves out what a phone doesn't need, for the QR code. */
function card(p, labels = [], { version = 3, few = false } = {}) {
  const four = version >= 4, star = (list, i) => (four && i === 0 && list.length > 1 ? ';PREF=1' : ''), out = ['BEGIN:VCARD', `VERSION:${four ? '4.0' : '3.0'}`], n = p.name;
  let groups = 0;
  const put = (name, types, value, l) => {
    const t = types.length ? `;TYPE=${four && types.length > 1 ? `"${types.join(',')}"` : types.join(',')}`.replace(/TYPE="?[^:]*/, (x) => (four ? x.toLowerCase().replace('type', 'TYPE') : x)) : '';
    if (l) { const g = `item${++groups}`; out.push(`${g}.${name}${t}:${value}`, `${g}.X-ABLabel:${esc(l)}`); } else out.push(`${name}${t}:${value}`);
  };
  const first = (list, i, types) => (!four && i === 0 && list.length > 1 ? [...types, 'PREF'] : types);
  if (few || four || n.first || n.last || n.middle || n.prefix || n.suffix) out.push(`N:${[n.last, n.first, n.middle, n.prefix, n.suffix].map((s) => esc(s || '')).join(';')}`); else out.push('N:;;;;');
  out.push(`FN:${esc(F.nameOf(p) || 'No name')}`);
  if (four && F.isCompany(p)) out.push('KIND:org');
  if (n.nick && !few) out.push(`NICKNAME:${n.nick.split(', ').map(esc).join(',')}`);
  for (const [k, l] of [['firstSound', 'FIRST'], ['middleSound', 'MIDDLE'], ['lastSound', 'LAST']]) if (n[k]) out.push(`X-PHONETIC-${l}-NAME:${esc(n[k])}`);
  for (const [i, { value: w }] of p.work.entries()) {
    if (few && i) break;
    const g = p.work.length > 1 && !few ? `item${++groups}.` : '';
    if (w.company || w.department) out.push(`${g}ORG:${[w.company || '', w.department].filter((s, k) => !k || s).map(esc).join(';')}`);
    if (w.title) out.push(`${g}TITLE:${esc(w.title)}`);
    if (w.sound && !i && !few) out.push(`X-PHONETIC-ORG:${esc(w.sound)}`);
  }
  for (const [i, x] of p.tel.entries()) { const t = TEL[x.label], c = four && t ? t.filter((s) => !['MAIN', 'OTHER', 'CAR'].includes(s)) : t; put(`TEL${star(p.tel, i)}`, first(p.tel, i, c || []), esc(x.value), t && (!four || c.length === t.length) ? '' : x.label); }
  for (const [i, x] of p.mail.entries()) { const t = four && x.label === 'other' ? null : PLACE[x.label]; put(`EMAIL${star(p.mail, i)}`, four ? t || [] : first(p.mail, i, [...(few ? [] : ['INTERNET']), ...(t || [])]), esc(x.value), t ? '' : x.label); }
  for (const x of p.addr) {
    const a = x.value, t = four && x.label === 'other' ? null : PLACE[x.label], value = [a.box, a.more, a.street, a.city, a.region, a.code, a.country].map((s) => esc(s || '')).join(';');
    if (a.cc && !few) { const g = `item${++groups}`; out.push(`${g}.ADR${t?.length ? `;TYPE=${four ? t.join().toLowerCase() : t.join()}` : ''}:${value}`); if (!t) out.push(`${g}.X-ABLabel:${esc(x.label)}`); out.push(`${g}.X-ABADR:${esc(a.cc)}`); } else put('ADR', t || [], value, t ? '' : x.label);
  }
  for (const x of p.web) put('URL', x.label === 'work' ? ['WORK'] : [], esc(x.value), few || x.label === 'work' ? '' : x.label);
  for (const x of p.date) {
    const d = F.dateOf(x.value), born = x.label === 'birthday';
    if (few && !born) continue;
    if (!d) { if (born && four) out.push(`BDAY;VALUE=text:${esc(x.value)}`); else put('X-ABDATE', [], esc(x.value), x.label); continue; }
    const y = d.y ? String(d.y).padStart(4, '0') : '', v = four ? (d.d ? `${y || '--'}${F.pairOf(d.m)}${F.pairOf(d.d)}` : x.value) : d.y || !d.d ? x.value : `1604-${F.pairOf(d.m)}-${F.pairOf(d.d)}`, omit = !four && !d.y && d.d ? ';X-APPLE-OMIT-YEAR=1604' : '';
    if (born) out.push(few && omit ? `BDAY:--${F.pairOf(d.m)}-${F.pairOf(d.d)}` : `BDAY${omit}:${v}`); else if (four && x.label === 'anniversary') out.push(`ANNIVERSARY:${v}`); else put(`X-ABDATE${omit}`, [], v, x.label);
  }
  if (!few) {
    for (const x of p.chat) { const u = /^https?:/i.test(x.value), k = Object.keys(SCHEMES).find((s) => SCHEMES[s].toLowerCase() === x.label.toLowerCase()); if (u) put(four ? `SOCIALPROFILE${x.label ? `;SERVICE-TYPE=${say(x.label)}` : ''}` : `X-SOCIALPROFILE${x.label ? `;TYPE=${say(x.label)}` : ''}`, [], x.value); else out.push(`IMPP;X-SERVICE-TYPE=${say(x.label.replace(/["\n]/g, ' '))}:${k || 'x-apple'}:${safeUri(x.value)}`); }
    for (const x of p.rel) if (four && KIN.has(x.label)) out.push(`RELATED;TYPE=${x.label};VALUE=text:${esc(x.value)}`); else put(four ? 'RELATED;VALUE=text' : 'X-ABRELATEDNAMES', [], esc(x.value), x.label);
    for (const x of p.own) out.push(`X-ALLODIAL-FIELD${x.label ? `;X-LABEL=${say(x.label.replace(/["\n]/g, "'"))}` : ''}:${esc(x.value)}`);
    for (const [k, v] of p.also) out.push(`X-ALLODIAL-ALSO;X-LABEL=${k}:${esc(v)}`);
    if (p.note) out.push(`NOTE:${esc(p.note)}`);
    const all = [...labels, ...(p.star ? ['starred'] : [])]; if (all.length) out.push(`CATEGORIES:${all.map(esc).join(',')}`);
    for (const x of p.pics) out.push(four ? `PHOTO:data:${x.type};base64,${toBase64(x.data)}` : `PHOTO;ENCODING=b;TYPE=${x.type.slice(6).toUpperCase()}:${toBase64(x.data)}`);
    for (const l of p.vcard) out.push(four ? l.replace(/^(LOGO|SOUND|KEY)((?:;[^:]*)?);ENCODING=(?:b|base64)((?:;[^:]*)?):(.*)$/i, (_, k, a, b, v) => { const t = /TYPE=([\w-]+)/i.exec(a + b)?.[1].toLowerCase(); return `${k}:data:${k.toUpperCase() === 'LOGO' ? `image/${t || 'jpeg'}` : k.toUpperCase() === 'SOUND' ? `audio/${t || 'basic'}` : 'application/pgp-keys'};base64,${v}`; }) : l);
    if (!p.vcard.some((l) => /^UID[;:]/i.test(l))) out.push(`UID:allodial-${p.id}`);
  }
  out.push('END:VCARD');
  return out.map(folded).join('\r\n') + '\r\n';
}
/** Everybody who isn't deleted, as one text. */
function write(book, { version = 3, people } = {}) {
  const list = people || S.usual().arrange([...book.people.values()].filter((p) => !p.gone)).map((x) => x.p), name = (id) => book.labels.get(id)?.name;
  return list.map((p) => card(p, p.labels.map(name).filter(Boolean), { version })).join('');
}
C.vcard = { read, cards, property, card, write, dateFrom, kindOf, folded };
})();
