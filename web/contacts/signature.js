// Finds a person in a text that was pasted, such as the end of an email or an address block. What it finds is always shown before it
// goes anywhere. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, S = C.finding;

const MAIL = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, WEB = /(?:https?:\/\/|www\.)[^\s<>|,;]+[^\s<>|,;.)]|(?<![\w@.-])(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|app|eu|de|at|ch|uk|fr|es|it|nl|be|pl|cz|se|no|dk|fi|ie|pt|gr|ca|us|au|nz|jp|cn|in|br|mx|info|biz|me|co|edu|gov)(?:\/[^\s<>|,;]*)?(?![\w@])/gi;
const NUMBER = /(?:\+|\(|00)?\d[\d\s().\-/–]{5,}\d(?:\s*(?:ext\.?|x|durchwahl|-)\s*\d{1,5})?/gi;
const LABELS = [
  [/(?:tele)?fax|^f$/i, 'work fax'], [/mobile?|mobil(?:telefon|funk)?|cell(?:ular|ulare)?(?: ?phone)?|handy|m[óo]vil|portable|^m$|^c$|gsm|natel/i, 'mobile'], [/home|priva?t|domicile|casa/i, 'home'], [/main|zentrale|switchboard|centralino|standard/i, 'main'],
  [/direct|direkt|office|work|b[üu]ro|bureau|oficina|ufficio|desk|durchwahl|^d$|^o$/i, 'work'], [/phone|tel(?:efon|ephone|éfono|efono|efoon)?|t[ée]l|fon|^t$|^p$|^ph$|ring|call/i, ''], [/whats ?app/i, 'mobile'],
];
const JOB = /\b(?:manager|director|direktor(?:in)?|engineer|developer|designer|architect(?:e|a)?|architekt(?:in)?|consultant|analyst|assistant|assistent(?:in)?|officer|president|vice president|vp|ceo|cto|cfo|coo|founder|co-?founder|gründer(?:in)?|partner(?:in)?|lead|leader|head of|leiter(?:in)?|leitung|professor(?:in)?|lecturer|teacher|lehrer(?:in)?|nurse|doctor|physician|surgeon|lawyer|attorney|anwalt|anwältin|solicitor|notary|notar(?:in)?|accountant|steuerberater(?:in)?|sales|marketing|editor|redakteur(?:in)?|journalist(?:in)?|author|scientist|researcher|wissenschaftliche|fellow|student|intern|coordinator|koordinator(?:in)?|specialist|technician|techniker(?:in)?|administrator|secretary|sekretariat|geschäftsführer(?:in)?|vorstand|inhaber(?:in)?|owner|gérant|directeur|directrice|ingénieur|responsable|chef(?:fe)?|gerente|ingeniero|ingeniera|abogad[oa]|direttore|responsabile|ingegnere|surveyor|carpenter|plumber|electrician|photographer|fotograf(?:in)?|musician|producer|agent|broker|advisor|adviser|berater(?:in)?|sachbearbeiter(?:in)?|referent(?:in)?|programme?r|chair(?:man|woman|person)?)\b/iu;
const UNIT = /^(?:department|dept\.?|abteilung|institute? (?:of|for|für)|institut|faculty|fakultät|school of|division|team|lehrstuhl|chair of|service|división|departamento|dipartimento)\b/iu;
const FIRM = /(?:^|\s)(?:gmbh(?: & co\.? ?kg)?|ag|kg|ohg|e\.?\s?v\.?|ug|gbr|inc\.?|incorporated|llc|l\.l\.c\.|llp|ltd\.?|limited|plc|corp\.?|corporation|co\.|company|s\.?a\.?r\.?l\.?|s\.a\.s?\.?|sas|s\.?r\.?l\.?|s\.p\.a\.|spa|s\.l\.?u?\.?|b\.?v\.?|n\.?v\.?|a\/s|aps|ab|oy|sp\. z o\.o\.|s\.r\.o\.|pty|kk|k\.k\.|group|gruppe|holding|university|universität|université|universidad|università|college|hospital|klinik|krankenhaus|bank|verlag|studio|studios|partners|associates|foundation|stiftung|association|labs?|clinic|praxis|bakery|council)\.?(?:$|[\s,|])/iu;
const STREET = /(?:^|\s)\d+[a-z]?(?:[-/]\d+[a-z]?)?,?\s+(?:[\p{L}'.-]+\s+){0,5}(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|drive|dr\.?|boulevard|blvd\.?|way|court|ct\.?|square|sq\.?|place|pl\.?|terrace|close|crescent|highway|hwy\.?|parkway|pkwy\.?|broadway|row|walk|mews|quay|hill|gardens?|park|rue|quai|chemin|all[ée]e|bd)\b|(?:stra(?:ß|ss)e|str\.|gasse|weg|platz|allee|ufer|damm|ring|steig|markt|berg|hof|chaussee|graben|zeile|promenade)\s+\d+\s*[a-z]?(?:\s*[-/]\s*\d+\s*[a-z]?)*\b|^(?:calle|c\/|avda?\.?|avenida|plaza|paseo|rúa|via|viale|piazza|corso|largo|rua|rue|avenue|place|boulevard|ul\.|ulica|al\.|am|an der|auf der|im)\s.*\d+/iu;
const COUNTRY = /^(?:germany|deutschland|austria|österreich|switzerland|schweiz|suisse|svizzera|france|spain|españa|italy|italia|portugal|netherlands|nederland|the netherlands|belgium|belgique|belgië|luxembourg|poland|polska|czechia|czech republic|česko|denmark|danmark|sweden|sverige|norway|norge|finland|suomi|iceland|ireland|united kingdom|uk|great britain|england|scotland|wales|usa|u\.s\.a\.|united states(?: of america)?|canada|mexico|méxico|brazil|brasil|argentina|chile|australia|new zealand|japan|china|india|israel|greece|turkey|türkiye|hungary|magyarország|romania|slovakia|slovenia|croatia|hrvatska|serbia|ukraine|estonia|latvia|lithuania|south africa|singapore|liechtenstein)\.?$/iu;
const BYE = /^(?:(?:kind|best|warm|many|with (?:best|kind))? ?(?:regards|wishes|thanks)|thanks|thank you|cheers|sincerely(?: yours)?|yours(?: (?:sincerely|truly|faithfully))?|best|all the best|take care|talk soon|(?:mit )?(?:freundlichen|besten|herzlichen|lieben|vielen)? ?gr(?:ü|ue)(?:ß|ss)en?|(?:beste|liebe|viele|herzliche|schöne|freundliche) gr(?:ü|ue)(?:ß|ss)e|mfg|lg|vg|cordialement|bien (?:à vous|cordialement)|salutations.*|(?:un )?(?:cordial )?saludos?.*|atentamente|cordiali saluti|distinti saluti|saluti|met vriendelijke groet(?:en)?|groeten|med vänliga hälsningar|mvh|sent from my .*|von meinem .* gesendet|envoyé de mon .*|--+|__+|==+)[,.!]?$/iu;
const TOWN = [
  [/^(?:([A-Z]{1,3})[- ])?(\d{4,5})\s+(\p{L}[\p{L}\s.'()/-]+)$/u, (m) => ({ code: m[2], city: m[3].trim(), ...(m[1] && { cc: { D: 'de', DE: 'de', A: 'at', AT: 'at', CH: 'ch', F: 'fr', FR: 'fr', I: 'it', IT: 'it', E: 'es', ES: 'es', B: 'be', BE: 'be', PL: 'pl' }[m[1]] }) })],
  [/^(\d{4}\s?[A-Z]{2})\s+(\p{L}[\p{L}\s.'-]+)$/u, (m) => ({ code: m[1], city: m[2] })],
  [/^(\d{2}-\d{3}|\d{3}\s\d{2})\s+(\p{L}[\p{L}\s.'-]+)$/u, (m) => ({ code: m[1], city: m[2] })],
  [/^(\p{L}[\p{L}\s.'-]+?),?\s+([A-Z]{2}|[A-Z][a-z]+(?: [A-Z][a-z]+)?),?\s+(\d{5}(?:-\d{4})?)$/u, (m) => ({ city: m[1], region: m[2], code: m[3] })],
  [/^(\p{L}[\p{L}\s.'-]+?),?\s+([A-Z]{2}),?\s+([A-Z]\d[A-Z]\s?\d[A-Z]\d)$/u, (m) => ({ city: m[1], region: m[2], code: m[3] })],
  [/^(\p{L}[\p{L}\s.'-]+?),?\s+(NSW|VIC|QLD|SA|WA|TAS|ACT|NT)\s+(\d{4})$/u, (m) => ({ city: m[1], region: m[2], code: m[3] })],
  [/^(?:(\p{L}[\p{L}\s.'-]+?),?\s+)?([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})$/u, (m) => ({ ...(m[1] && { city: m[1] }), code: m[2] })],
];
const town = (s) => { for (const [r, f] of TOWN) { const m = r.exec(s); if (m) return f(m); } return null; };

/** Something like Ana Ruiz, with a title or without. */
function isName(s) {
  if (s.length > 60 || /[\d@:|/\\]/.test(s) || JOB.test(s) || UNIT.test(s) || FIRM.test(s) || COUNTRY.test(s) || BYE.test(s)) return false;
  const p = F.splitName(s), l = [p.first, p.middle, p.last].filter(Boolean).join(' ').split(' ');
  if (F.isEast(s)) return [...s.replace(/\s/g, '')].length <= 6;
  return l.length >= 2 && l.length <= 5 && l.every((w) => /^\p{Lu}[\p{L}'’.-]*$/u.test(w) || /^(?:de|del|della|di|da|do|dos|das|du|la|le|van|von|vom|zu|zum|zur|der|den|ter|ten|bin|ibn|al|el|af|av|y|e)$/.test(w));
}
const labelFor = (s) => { const t = s.replace(/[\s:.·•()-]+$/g, '').replace(/^[\s:.·•()|,-]+/g, '').trim(); if (!t) return null; for (const [r, l] of LABELS) if (r.test(t)) return l; return null; };

/** What was found: { name, work, tel, mail, web, addr, rest } with values as in a person. `rest` are the lines that nothing was made of. */
function read(text) {
  const out = { name: {}, work: {}, tel: [], mail: [], web: [], addr: [], rest: [] }, left = [];
  const lines = String(text).slice(0, 20000).replace(/\r\n?/g, '\n').replace(/[\u00a0\u2000-\u200b\u202f\ufeff]/g, ' ').split('\n').slice(0, 200).map((s) => s.replace(/^[>\s*]+/, '').replace(/<(?:mailto:)?([^<>]*)>/g, ' $1 ').trim());
  const more = (list, label, value) => { const k = C.same ? JSON.stringify(C.same.valueKey(list === out.tel ? 'tel' : list === out.mail ? 'mail' : 'web', value)) : value; if (!list.some((x) => x.k === k)) list.push({ label, value, k }); };
  for (const whole of lines) {
    if (!whole || BYE.test(whole)) { left.push(''); continue; }
    let found = false;
    for (let s of whole.split(/\s+[|•·▪►✆☎✉]\s*|\s{3,}|\t+|^[|•·▪►✆☎✉]\s*/)) {
      if (!s?.trim()) continue;
      s = s.trim().replace(MAIL, (m) => { more(out.mail, '', m.replace(/^mailto:/, '')); found = true; return ' '; });
      s = s.replace(WEB, (m) => { if (!out.mail.some((x) => x.value.endsWith(m))) more(out.web, '', m.replace(/\/$/, '')); found = true; return ' '; });
      s = s.trim();
      if (/^(?:e-?mail|mail|e|web(?:site)?|w|url|internet|www|homepage|site)?\s*[:.]?$/i.test(s)) continue;
      const place = town(s) || STREET.test(s) || s.split(/,\s*/).some((x) => town(x));
      let at = 0, numbers = 0, gap = '';
      if (!place || /\+\d/.test(s)) for (const m of s.matchAll(NUMBER)) {
        const digits = m[0].replace(/\D/g, '').length, l = labelFor(s.slice(at, m.index));
        if (digits < 6 || digits > 17 || (l === null && !/[+(\-/ ]/.test(m[0].trim()) && digits < 7) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(m[0].trim())) continue;
        if (l === null && !/^\s*[([]?\s*$/.test(s.slice(at, m.index)) && !/^\s*[,;/&]?\s*$/.test(s.slice(at, m.index)) && !/^\+/.test(m[0])) continue;
        const after = numbers ? '' : /^\s*[([]\s*([\p{L} ]+)\s*[)\]]/u.exec(s.slice(m.index + m[0].length))?.[1];
        gap = l ?? (after ? labelFor(after) : null) ?? (numbers ? gap : ''); more(out.tel, gap, m[0].trim().replace(/[\s–-]+$/, '')); at = m.index + m[0].length; numbers++; found = true;
      }
      if (numbers) { s = s.slice(at).replace(/^\s*[([][\p{L} ]+[)\]]/u, '').trim(); if (!s) continue; }
      left.push(s.replace(/^(?:address|adresse|anschrift|dirección|indirizzo)\s*:\s*/i, '').replace(/^[,;|]+|[,;|]+$/g, '').trim());
    }
    if (found) continue;
  }
  // An address is a line with a town in it, and what looks like a street next to it.
  const rest = left.filter((s, i) => s || left[i - 1]);
  for (let i = 0; i < rest.length; i++) {
    const parts = rest[i].split(/,\s*|\s[–—-]\s/), whole = town(rest[i]);
    let a = whole, used = [i], at = -1;
    if (!whole && parts.length > 1) { at = parts.findIndex((p, k) => town(p) || (k + 1 < parts.length && town(`${p}, ${parts[k + 1]}`))); if (at >= 0) { const two = !town(parts[at]); a = { ...town(two ? `${parts[at]}, ${parts[at + 1]}` : parts[at]) }; if (at) a.street = parts.slice(0, at).join(', '); const tail = parts.slice(at + 1 + two); if (tail.length) a.country = tail.join(', '); if (!a.city && at > 0 && a.code) { const l = a.street.split(', '); a.city = l.pop(); a.street = l.join(', ') || undefined; } } }
    if (!a) continue;
    a = { ...a };
    if (!a.city && a.code && !a.street && rest[i - 1] && !STREET.test(rest[i - 1])) { a.city = rest[i - 1]; used.push(i - 1); }
    const above = Math.min(...used) - 1;
    if (!a.street) for (const k of [above, above - 1]) { if (!rest[k]) break; if (STREET.test(rest[k])) { a.street = rest[k]; used.push(k); if (k === above - 1) { a.more = rest[above]; used.push(above); } break; } }
    if (!a.street && rest[above] && !isName(rest[above]) && !JOB.test(rest[above]) && /\d/.test(rest[above])) { a.street = rest[above]; used.push(above); }
    if (!a.country && rest[i + 1] && COUNTRY.test(rest[i + 1])) { a.country = rest[i + 1].replace(/\.$/, ''); used.push(i + 1); }
    for (const k of Object.keys(a)) if (!a[k]) delete a[k];
    out.addr.push({ label: '', value: F.value('addr', a) });
    for (const k of used) rest[k] = '';
  }
  for (let i = 0; i < rest.length; i++) if (rest[i] && !out.addr.length && STREET.test(rest[i]) && !isName(rest[i])) { out.addr.push({ label: '', value: { street: rest[i] } }); rest[i] = ''; }
  // The name is most likely the first line that looks like one, above all if the email address has the same word in it.
  const local = out.mail.map((m) => S.fold(m.value.split('@')[0])).join(' '), host = out.mail.map((m) => S.fold(m.value.split('@')[1].split('.').slice(0, -1).join(' '))).concat(out.web.map((w) => S.fold(w.value.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].split('.').slice(0, -1).join(' ')))).join(' ');
  let best = -1, most = 0;
  rest.forEach((s, i) => {
    const head = s.split(/,\s+(?=\p{Lu})/u)[0];
    if (!s || !(isName(s) || isName(head))) return;
    const n = 1 + (S.fold(head).split(/[\s.-]+/).some((w) => w.length > 2 && local.includes(w)) ? 5 : 0) - i * 0.05;
    if (n > most) { most = n; best = i; }
  });
  if (best >= 0) { let s = rest[best]; if (!isName(s)) { const [head, ...tail] = s.split(/,\s+/); s = head; const t = tail.join(', '); if (JOB.test(t)) out.work.title = t; else rest.push(t); } rest[best] = ''; out.name = F.splitName(s); }
  const take = (k, f) => { if (out.work[k]) return; const i = rest.findIndex((s) => s && f(s)); if (i >= 0) { out.work[k] = rest[i]; rest[i] = ''; } };
  const strong = (s) => FIRM.test(s) && !JOB.test(s), homes = (s) => host && s.length < 60 && S.fold(s).split(/[\s.&-]+/).some((w) => w.length > 3 && host.replace(/[\s-]/g, '').includes(w)) && !/[.!?]$/.test(s);
  take('department', (s) => UNIT.test(s) && s.length < 90); take('company', strong); take('company', (s) => homes(s) && !JOB.test(s)); take('title', (s) => JOB.test(s) && s.length < 90 && !/[.!?]$/.test(s));
  if (out.work.title && !out.work.company) { const m = /^(.*?)(?:\s+(?:at|bei|chez|en|@)\s+|,\s+|\s+[–—-]\s+)(.+)$/u.exec(out.work.title); if (m && (FIRM.test(m[2]) || homes(m[2]) || / (?:at|bei|chez|@) /.test(out.work.title)) && JOB.test(m[1])) { out.work.title = m[1]; out.work.company = m[2]; } }
  if (out.mail.length && !out.name.first) { const m = /^([\p{L}]{2,})[._]([\p{L}]{2,})$/u.exec(out.mail[0].value.split('@')[0]); if (m) { const up = (s) => s[0].toUpperCase() + s.slice(1); out.name = { first: up(m[1]), last: up(m[2]) }; } }
  out.rest = rest.filter(Boolean);
  for (const k of ['tel', 'mail', 'web']) out[k] = out[k].map(({ label, value }) => ({ label: k === 'tel' ? label || (out.work.company && k === 'tel' ? 'work' : '') : k === 'mail' && out.work.company && !/@(?:gmail|googlemail|outlook|hotmail|yahoo|icloud|me|gmx|web|proton(?:mail)?|posteo|mailbox)\./i.test(value) ? 'work' : '', value }));
  if (out.addr[0] && out.work.company) out.addr[0].label = 'work';
  return out;
}
/** If a text looks as if there is more in it than one field takes. */
const worth = (s) => { if (!/\n/.test(s.trim()) || s.length > 20000) return false; const r = read(s); return (r.mail.length > 0) + (r.tel.length > 0) + (r.addr.length > 0) + (r.web.length > 0) + (!!r.name.first) >= 2; };
C.signature = { read, worth };
})();
