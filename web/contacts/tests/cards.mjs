// vCards as they come from Google, Apple, Outlook and Android, there and back. The people are made up.
import { C, F, J, text, bytes, tests, random } from './load.mjs';
const t = tests('cards'), V = C.vcard, L = (...l) => l.join('\r\n') + '\r\n';
const short = (p) => { const o = JSON.parse(F.lineOf(p)); delete o.id; delete o.vcard; for (const k of F.KINDS) if (o[k]) o[k] = o[k].map((x) => (x[1] ? [x[1], x[2]] : x[2])); return o; };
const one = async (s) => (await V.read(typeof s === 'string' ? bytes(s) : s)).people[0];
const JPG = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

// Android, 2.1 with quoted-printable, soft line breaks and its own fields
let x = await one(L('BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=4D=C3=BC=6C=6C=65=72;=4A=C3=B6=72=67;;=', '=44=72=2E;', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=44=72=2E=20=4A=C3=B6=72=67=20=4D=C3=BC=6C=6C=65=72', 'X-ANDROID-CUSTOM:vnd.android.cursor.item/nickname;Jojo;1;;;;;;;;;;;;;', 'TEL;CELL;PREF:+49 171 2345678', 'TEL;X-CUSTOM(CHARSET=UTF-8,ENCODING=QUOTED-PRINTABLE,=42=6F=6F=74=C3=9F):0431 998', 'TEL;WORK;FAX:0431 111', 'EMAIL;HOME:joerg@example.org', 'ADR;HOME;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;;=53=74=72=61=C3=9F=65=20=31;=4B=69=65=6C;;=32=34=31=30=33;', 'NOTE;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=45=69=6E=73=0A=5A=77=65=69', 'BDAY:1980-02-29', 'X-ANDROID-CUSTOM:vnd.android.cursor.item/contact_event;--05-04;0;Name day;;;;;;;;;;;;', 'X-ANDROID-CUSTOM:vnd.android.cursor.item/relation;Eva;14;;;;;;;;;;;;;', 'PHOTO;ENCODING=BASE64;JPEG:' + JPG.slice(0, 60), ' ' + JPG.slice(60, 120), ' ' + JPG.slice(120), '', 'X-SAMSUNG-THING:abc', 'END:VCARD'));
t.same('Android 2.1', short(x.person), { name: { prefix: 'Dr.', first: 'Jörg', last: 'Müller', nick: 'Jojo' }, tel: [['mobile', '+49 171 2345678'], ['Bootß', '0431 998'], ['work fax', '0431 111']], mail: [['home', 'joerg@example.org']], addr: [['home', { street: 'Straße 1', city: 'Kiel', code: '24103' }]], date: [['birthday', '1980-02-29'], ["Name day", "--05-04"]], rel: [['spouse', 'Eva']], note: 'Eins\nZwei', pics: x.person.pics.map((p) => [p.type, p.data.length, p.sum]) });
t.check('with its picture', x.person.pics.length === 1 && Buffer.from(x.person.pics[0].data).toString('base64') === JPG);
t.same('and what isn’t known', x.person.vcard, ['X-SAMSUNG-THING:abc']);

// Apple 3.0
const apple = L('BEGIN:VCARD', 'VERSION:3.0', 'PRODID:-//Apple Inc.//iPhone OS 17.1//EN', 'N:Ruiz;Ana;María;Dr.;', 'FN:Dr. Ana María Ruiz', 'X-PHONETIC-FIRST-NAME:Ah-na', 'NICKNAME:Anita', 'ORG:Baker\\, Smith & Co;Ovens;', 'TITLE:Head of bread', 'EMAIL;type=INTERNET;type=HOME;type=pref:ana@example.org', 'item1.EMAIL;type=INTERNET:boat@example.org', 'item1.X-ABLabel:Boat', 'TEL;type=CELL;type=VOICE:(415) 555-0101', 'TEL;type=IPHONE;type=CELL;type=VOICE;type=pref:+1 415 555 0100', 'TEL;type=HOME;type=FAX:1', 'item2.ADR;type=HOME;type=pref:;;12 Long Road\\nFlat 3;Leeds;;LS1 1AA;United Kingdom', 'item2.X-ABADR:gb', 'item3.URL;type=pref:http\\://example.org', 'item3.X-ABLabel:_$!<HomePage>!$_', 'BDAY;X-APPLE-OMIT-YEAR=1604:1604-05-03', 'item4.X-ABDATE;type=pref:2010-06-12', 'item4.X-ABLabel:_$!<Anniversary>!$_', 'item5.X-ABRELATEDNAMES;type=pref:Bo Lind', 'item5.X-ABLabel:_$!<Spouse>!$_', 'IMPP;X-SERVICE-TYPE=Skype;type=HOME;type=pref:skype:ana.r', 'X-SOCIALPROFILE;type=twitter;x-user=ana:http://twitter.com/ana', 'NOTE:First\\nSecond\\, with a comma\\; and more\\\\', 'item6.X-WEIRD;type=pref:1\\;2', 'item6.X-ABLabel:Mine', 'CATEGORIES:Friends,Choir\\, Tuesday', 'UID:1234-ABCD', 'X-ABUID:9\\:ABPerson', 'REV:2024-01-01T00:00:00Z', 'END:VCARD');
x = await one(apple);
const want = { name: { prefix: 'Dr.', first: 'Ana', middle: 'María', last: 'Ruiz', nick: 'Anita', firstSound: 'Ah-na' }, tel: [['mobile', '+1 415 555 0100'], ['mobile', '(415) 555-0101'], ['home fax', '1']], mail: [['home', 'ana@example.org'], ['Boat', 'boat@example.org']], addr: [['home', { street: '12 Long Road\nFlat 3', city: 'Leeds', code: 'LS1 1AA', country: 'United Kingdom', cc: 'gb' }]], web: [['home page', 'http://example.org']], chat: [['Skype', 'ana.r'], ['Twitter', 'ana']], date: [['birthday', '--05-03'], ['anniversary', '2010-06-12']], rel: [['spouse', 'Bo Lind']], work: [{ company: 'Baker, Smith & Co', department: 'Ovens', title: 'Head of bread' }], note: 'First\nSecond, with a comma; and more\\' };
t.same('Apple 3.0', short(x.person), want); t.same('its groups', x.labels, ['Friends', 'Choir, Tuesday']);
t.same('what isn’t known, with its label', x.person.vcard, ['X-WEIRD;TYPE=pref;X-LABEL=Mine:1\\;2', 'UID:1234-ABCD', 'X-ABUID:9\\:ABPerson']);
for (const version of [3, 4]) { const y = await one(V.card(x.person, x.labels, { version })); t.same(`there and back as ${version}.0`, [short(y.person), y.labels, [...y.person.vcard].sort()], [want, x.labels, [...x.person.vcard].sort()]); }

// Google 3.0 and Apple's groups, which are cards of their own
let r = await V.read(bytes(L('BEGIN:VCARD', 'VERSION:3.0', 'FN:Bo Lind', 'N:Lind;Bo;;;', 'TEL;TYPE=CELL:070 123', 'item1.TEL:9', 'item1.X-ABLabel:Garage', 'BDAY:--0230', 'PHOTO:https://lh3.example.com/x', 'CATEGORIES:myContacts,starred,Band', 'UID:aa-1', 'END:VCARD', 'BEGIN:VCARD', 'VERSION:3.0', 'N:Choir;;;;', 'FN:Choir', 'X-ADDRESSBOOKSERVER-KIND:group', 'X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:AA-1', 'UID:g', 'END:VCARD')));
t.same('Google', [r.people.length, short(r.people[0].person), r.people[0].labels], [1, { name: { first: 'Bo', last: 'Lind' }, tel: [['mobile', '070 123'], ['Garage', '9']], date: [['birthday', '--0230']], star: 1 }, ['Band', 'Choir']]);
t.check('a picture on the net is kept as a link and told', r.people[0].person.vcard.includes('PHOTO:https://lh3.example.com/x') && /only a web link/.test(r.problems.join()), r);

// Outlook 2.1 with another way to write letters, and a 3.0 card that doesn't say which
const latin = Buffer.from(L('BEGIN:VCARD', 'VERSION:2.1', 'N;LANGUAGE=de;CHARSET=Windows-1252:Größe;Zoë', 'FN;CHARSET=Windows-1252:Zoë Größe', 'ORG:Käse AG', 'TITLE:Chefin', 'TEL;WORK;VOICE:0761 1', 'ADR;WORK;PREF:;;Weg 1;Ort;;79100;Deutschland', 'LABEL;WORK;PREF;ENCODING=QUOTED-PRINTABLE:Weg 1=0D=0A=', '79100 Ort=0D=0A=', 'Deutschland', 'X-MS-OL-DEFAULT-POSTAL-ADDRESS:2', 'EMAIL;PREF;INTERNET:zoe@example.org', 'REV:20240101T000000Z', 'END:VCARD', 'BEGIN:VCARD', 'VERSION:3.0', 'FN:José', 'END:VCARD'), 'latin1');
r = await V.read(new Uint8Array(latin));
t.same('Outlook 2.1', [short(r.people[0].person), r.people[0].person.vcard], [{ name: { first: 'Zoë', last: 'Größe' }, tel: [['work', '0761 1']], mail: ['zoe@example.org'], addr: [['work', { street: 'Weg 1', city: 'Ort', code: '79100', country: 'Deutschland' }]], work: [{ company: 'Käse AG', title: 'Chefin' }] }, ['X-MS-OL-DEFAULT-POSTAL-ADDRESS:2']]);
t.same('letters that no one explained', r.people[1].person.name, { first: 'José' });
t.same('Japanese in Shift_JIS', (await one(new Uint8Array([...bytes('BEGIN:VCARD\nVERSION:2.1\nN;CHARSET=SHIFT_JIS:'), 0x8e, 0x52, 0x93, 0x63, 0x3b, 0x91, 0xbe, 0x98, 0x59, ...bytes('\nEND:VCARD\n')]))).person.name, { first: '太郎', last: '山田' });
t.same('two bytes for each letter', (await one(new Uint8Array([0xff, 0xfe, ...Buffer.from(L('BEGIN:VCARD', 'VERSION:3.0', 'N:Žák;Jiří;;;', 'FN:Jiří Žák', 'END:VCARD'), 'utf16le')]))).person.name, { first: 'Jiří', last: 'Žák' });

// 4.0
x = await one(L('BEGIN:VCARD', 'VERSION:4.0', 'KIND:individual', 'FN:Simon Perreault', 'N:Perreault;Simon;;;ing. jr,M.Sc.', 'BDAY:--0203', 'ANNIVERSARY:20090808T1430-0500', 'GENDER:M', 'LANG;PREF=1:fr', 'ORG;TYPE=work:Viagenie', 'ADR;TYPE=work;LABEL="Line 1\\nLine 2":;Suite D2-630;2875 Laurier;Quebec;QC;G1V 2M2;Canada', 'TEL;VALUE=uri;TYPE="work,voice";PREF=1:tel:+1-418-656-9254;ext=102', 'TEL;VALUE=uri;TYPE="work,cell,voice,video,text":tel:+1-418-262-6501', 'EMAIL;TYPE=work:simon@example.com', 'RELATED;TYPE=friend;VALUE=text:Marc', 'RELATED;TYPE=contact:http://example.com/x', 'GEO;TYPE=work:geo:46.772673,-71.282945', 'TZ:-0500', 'URL;TYPE=home:http://nomis80.example', `PHOTO:data:image/jpeg;base64,${JPG}`, 'END:VCARD'));
t.same('the card in the standard', short(x.person), { name: { first: 'Simon', last: 'Perreault', suffix: 'ing. jr, M.Sc.' }, tel: [['work', '+1-418-656-9254;ext=102'], ['work mobile', '+1-418-262-6501']], mail: [['work', 'simon@example.com']], addr: [['work', { street: '2875 Laurier', more: 'Suite D2-630', city: 'Quebec', region: 'QC', code: 'G1V 2M2', country: 'Canada' }]], web: [['home page', 'http://nomis80.example']], date: [['birthday', '--02-03'], ['anniversary', '2009-08-08']], rel: [['friend', 'Marc']], work: [{ company: 'Viagenie' }], pics: x.person.pics.map((p) => [p.type, p.data.length, p.sum]) });
t.same('and the rest of it', x.person.vcard, ['GENDER:M', 'LANG;PREF=1:fr', 'RELATED;TYPE=contact:http://example.com/x', 'GEO;TYPE=work:geo:46.772673,-71.282945', 'TZ:-0500']);

// How a name is meant
const name = async (...l) => { const p = (await one(L('BEGIN:VCARD', 'VERSION:3.0', ...l, 'END:VCARD'))).person; return [F.nameOf(p), p.name]; };
t.same('family name first', await name('N:Nagy;Anna;;;', 'FN:Nagy Anna'), ['Nagy Anna', { first: 'Anna', last: 'Nagy', order: 'last' }]);
t.same('Japanese', await name('N:山田;太郎;;;', 'FN:山田太郎', 'X-PHONETIC-LAST-NAME:やまだ'), ['山田太郎', { first: '太郎', last: '山田', lastSound: 'やまだ' }]);
t.same('another name to show', await name('N:Holiday;Eleanora;;;', 'FN:Billie H'), ['Billie H', { first: 'Eleanora', last: 'Holiday', as: 'Billie H' }]);
t.same('only a whole name', await name('N:;;;;', 'FN:Ludwig van Beethoven'), ['Ludwig van Beethoven', { first: 'Ludwig', last: 'van Beethoven' }]);
t.same('a company', await name('N:;;;;', 'FN:Acme', 'ORG:Acme'), ['Acme', {}]);
t.same('one name', await name('N:;Madonna;;;', 'FN:Madonna'), ['Madonna', { first: 'Madonna' }]);

// Bad files give a message or what is good in them
r = await V.read(bytes(L('BEGIN:VCARD', 'VERSION:3.0', 'FN:A', 'this is nothing', 'TEL:1', 'END:VCARD', 'BEGIN:VCARD', 'END:VCARD', 'BEGIN:VCARD', 'VERSION:3.0', 'FN:Cut off', 'TEL:2')));
t.check('what is wrong is said', r.people.length === 2 && r.problems.some((s) => /Line 4, in the card of A/.test(s)) && r.problems.some((s) => /Cut off, is incomplete/.test(s)) && r.problems.some((s) => /One card was empty/.test(s)), r.problems);
for (const s of ['', 'hello', '\0\0\0\0', 'BEGIN:VCARD\n'.repeat(5000), '<html>']) { try { const got = await V.read(bytes(s)); t.check('nothing comes from nothing', got.people.length === 0, got.people.length); } catch (e) { t.check('it says so', e.constructor === Error, e.stack); } }
x = await one(L('BEGIN:VCARD', 'VERSION:3.0', 'FN:<img src=x onerror=alert(1)>', 'URL:javascript:alert(1)', 'END:VCARD')); t.check('a link that isn’t one', F.linkOf(x.person.web[0].value) === null && F.linkOf('example.org/x') === 'https://example.org/x' && F.linkOf('data:text/html,x') === null && F.linkOf('https://a@b.com') === null);
{ const R = random(3), base = bytes(apple); for (let i = 0; i < 1500; i++) { const b = base.slice(0, R.yes(0.3) ? R.int(base.length) : base.length); for (let k = R.int(12); k >= 0; k--) b[R.int(b.length)] = R.int(256); try { await V.read(b); } catch (e) { if (e.constructor !== Error) t.check('a spoiled card', false, e.stack); } } t.check('1,500 spoiled cards', true); }

// Everything there and back
const odd = ['Ana', 'Ö;ß', 'a,b', 'x\\y', '"q"', 'ü'.repeat(60), '山田', '👩‍👩‍👧 x', 'a: b', '=1+1', '\\n', 'é'], kinds = { tel: (R) => `+${R.int(1e9)}`, date: (R) => R.of(['1990-05-03', '--02-29', 'long ago', '2001']) };
for (let i = 0; i < 1500; i++) {
  const R = random(i), v = () => R.of(odd) + R.int(99), o = { name: {} };
  for (const k of F.NAME) if (k !== 'order' && k !== 'as' && R.yes(0.4)) o.name[k] = v(); if (R.yes(0.2)) o.name.as = `Zed ${v()}`; o.name.last ??= 'Z';
  for (const k of F.KINDS) if (R.yes(0.5)) o[k] = Array.from({ length: 1 + R.int(3) }, () => F.item(k, R.of([...C.LABELS[k], ...(k === 'work' ? [] : ['Own, one', 'Mein "Boot"'.replace(/"/g, '')])]) || '', F.PARTS[k] ? Object.fromEntries(F.PARTS[k].filter((p) => p !== 'cc' && p !== 'sound' && R.yes(0.7)).map((p) => [p, v()]).concat([[F.PARTS[k][0], v()]])) : kinds[k]?.(R) || v().replace(/^=/, 'e')));
  if (R.yes(0.5)) o.note = `${v()}\n${v()}`; if (R.yes(0.3)) o.star = 1; if (R.yes(0.2)) o.also = [['first', v()]];
  if (R.yes(0.3)) o.pics = [{ type: 'image/jpeg', data: new Uint8Array(Buffer.from(JPG, 'base64')) }];
  const p = F.person(o), sort = (q) => { const s = short(q); return s; };
  for (const version of [3, 4]) { const s = V.card(p, ['A,b'], { version }), y = await one(s); t.same(`${i} as ${version}.0`, [sort(y.person), y.labels], [sort(p), ['A,b']]); if (s.split('\r\n').some((l) => bytes(l).length > 75)) t.check('a line is too long', false, s); }
}
t.end();
