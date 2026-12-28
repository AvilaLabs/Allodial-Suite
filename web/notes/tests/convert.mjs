// Notes from elsewhere and for elsewhere, the file itself, finding and reminders, and files that somebody made to do harm.
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), N = need('../convert.js'), Zip = need('../../zip.js'), F = N.format, E = N.edit, C = N.convert, S = N.find;
let bad = 0, checks = 0;
const check = (n, ok, extra) => { checks++; if (!ok) { bad++; console.log('BAD ', n, extra === undefined ? '' : JSON.stringify(extra)?.slice(0, 1500)); } };
const said = (body) => body.map((l) => `${'>'.repeat(l.a.in || 0)}${{ h1: '#', h2: '##', bullet: '-', number: '1', check: l.a.done ? '+' : 'o' }[l.a.is] || ''}${l.a.is ? ' ' : ''}${l.runs.map((r) => { const k = Object.keys(r.a).sort().join(''); return k ? `{${k}:${r.t}}` : r.t; }).join('')}`).join('|');
const is = (n, v, want) => check(n, JSON.stringify(v) === JSON.stringify(want), v);
const bytes = (s) => new TextEncoder().encode(s), back = (b) => F.read(b);
const refuses = async (n, f, say) => { let e = null; try { await f(); } catch (x) { e = x; } check(n, e && (!say || say.test(e.message)), e?.message ?? 'it was taken'); };

// ---- the file ----------------------------------------------------------------------------------------------------
{
  const pic = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30, 8, 6, 0, 0, 0]), id = F.nameOf(pic);
  const b = F.make({ labels: new Map([['l1', 'Home']]), pics: new Map([[id, { type: 'image/png', bytes: pic }], ['unused', { type: 'image/png', bytes: pic }]]), seen: { a: 2 },
    notes: [F.note({ id: 'n1', title: 'Shopping', color: 'sand', labels: ['l1'], pin: 1, remind: { at: '2027-01-02T09:00', every: 'week' }, made: 5, at: 6, media: [{ pic: id, w: 40, h: 30, alt: 'A plant' }, { draw: 'd1', w: 100, h: 50, strokes: ['ink 4 1 1 5 5'] }], body: [F.row('a', F.shape({ is: 'check', done: 1, in: 1 }), [F.run('Milk '), F.run('now', F.look({ b: 1, link: 'https://a.de/' }))])] }), F.note({ id: 'n2', gone: 7 })] });
  const w = F.write(b), r = back(w);
  check('the same bytes again', Buffer.compare(F.write(r), w) === 0);
  check('everything is in it', said(r.notes[0].body) === '>+ Milk {blink:now}' && r.notes[0].remind.every === 'week' && r.pics.size === 1 && r.notes[0].media.length === 2 && r.labels.get('l1') === 'Home', r.notes);
  is('a small picture for Drive', N.preview(w), { title: 'Shopping', paras: [] });
  check('the words for searching', /Shopping\nMilk now/.test(N.text(w)) && /Home/.test(N.text(w)) && /A plant/.test(N.text(w)));
  check('an empty board', new TextDecoder().decode(N.blank()) === '{"alnotes":1}\n\n' && back(new Uint8Array()).notes.length === 0);
  // What a later version adds stays in the file.
  const later = '{"alnotes":1,"theme":{"a":[1,2]}}\n{"id":"n","title":"x","body":[["a","t",{"is":"quote","tint":"red"}],["b",[["t",{"glow":1}]]]],"color":"mauve","media":[{"id":"m1","sound":"x"}],"mood":3}\n{"rule":"r1","x":1}\n\n';
  check('what isn’t known stays', new TextDecoder().decode(F.write(back(bytes(later)))) === later, new TextDecoder().decode(F.write(back(bytes(later)))));
  await refuses('a newer file', () => back(bytes('{"alnotes":2}\n\n')), /newer/);
  await refuses('one that is cut off', () => back(w.slice(0, w.length - 5)), /damaged/);
  await refuses('one that is cut off in the text', () => back(w.slice(0, 300)), /damaged/);
  await refuses('something else', () => back(bytes('hello\n\n')), /isn’t a board/);
  for (const s of ['{"alnotes":1}\n[]\n\n', '{"alnotes":1}\nnull\n\n', '{"alnotes":1}\n{"id":"a","body":[1]}\n\n', '{"alnotes":1}\n{"id":"../a"}\n\n', `{"alnotes":1}\n{"id":"a","x":${'['.repeat(1e5)}${']'.repeat(1e5)}}\n\n`]) { let o; try { o = F.write(back(bytes(s))); } catch (e) { o = e; } check('damage is a message or left out', o instanceof Uint8Array ? o.length < 200 : /damaged|isn’t/.test(o.message), s.slice(0, 60)); }
  const evil = back(bytes('{"alnotes":1,"labels":[["l","<img src=x onerror=alert(1)>"]]}\n{"id":"a","title":"a\\u0000b\\nc","body":[["x",[["go",{"link":"javascript:alert(1)"}],["to",{"link":"data:text/html,x"}]]]],"media":[{"pic":"__proto__","w":-5,"h":1e99},{"draw":"d","strokes":["ink 4 1 1 \\"/><script>"]}],"remind":{"at":"2027-02-31T09:00"},"gone":-1}\n{"id":"a"}\n\n')), n = evil.notes[0];
  check('only good links, places and times', n.title === 'ab c' && !n.body[0].runs.some((r) => r.a.link) && !n.media.some((m) => m.pic) && !n.media[0].strokes.length && !n.remind && !n.gone && evil.notes[1].id !== 'a', evil.notes);
}

// ---- Markdown ----------------------------------------------------------------------------------------------------------
const md = (s) => C.fromMarkdown(s);
is('a title and lines', (({ title, body }) => [title, said(body)])(md('# Trip\n\nTake **the** *old* map\nand ~~two~~ shoes\n\nLater')), ['Trip', 'Take {b:the} {i:old} map|and {s:two} shoes||Later']);
is('lists', said(md('- [ ] Milk\n    - [x] Oat\n- [X] Bread\n\n1. one\n2. two\n   - under\n* dot').body), 'o Milk|>+ Oat|+ Bread|1 one|1 two|>- under|- dot');
is('headings and links', said(md('intro\n\n## Part\n\n### Less\ntext [go](https://a.de/x_(y)) <https://b.de> https://c.de/a.b. [no](javascript:x)').body), 'intro|# Part|## Less|text {link:go} {link:https://b.de} {link:https://c.de/a.b}. no');
is('letters that aren’t marks', said(md('2 * 3 * 4, snake_case_name, \\*so\\*, a &amp; b').body), '2 * 3 * 4, snake_case_name, *so*, a & b');
is('pictures', md('![a plant](Pictures/x%20y.png) ![](b.jpg)').pics, [{ src: 'Pictures/x%20y.png', alt: 'a plant' }, { src: 'b.jpg', alt: '' }]);
{ // There and back.
  const bits = ['milk', '**', '*so*', '_', '- x', '1. y', '# z', '> q', '[a](b)', '`c`', '<u>', '~~', '\\', 'and', '&amp;', '---', '[ ]', '+', '=', 'https://a.de/b', '|', '  ', 'ü', '😀', '!', '1)'];
  let seed = 5; const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
  let odd = 0;
  for (let i = 0; i < 6000; i++) {
    const body = Array.from({ length: 1 + rnd(6) }, () => { const a = [{}, {}, {}, { is: 'h1' }, { is: 'h2' }, { is: 'bullet' }, { is: 'check' }, { is: 'check', done: 1 }, { is: 'number' }][rnd(9)], runs = rnd(7) || a.is?.[0] === 'h' ? F.join(Array.from({ length: 1 + rnd(3) }, () => F.run(Array.from({ length: 1 + rnd(3) }, () => bits[rnd(bits.length)]).join(' '), F.look([{}, {}, { b: 1 }, { i: 1 }, { s: 1 }, { u: 1 }, { b: 1, i: 1 }, { link: 'https://x.de/' }][rnd(8)])))) : []; return F.row(F.lineId(), F.shape(a), runs); });
    const text = (b) => b.map((l) => `${/^h/.test(l.a.is) && !F.plain(l.runs).trim() ? '' : l.a.is || ''}${l.a.done || ''}:${F.plain(l.runs).replace(/\s+/g, ' ').trim()}`).join('|').replace(/(\|:)+$/, '').replace(/^(:\|)+/, '').replace(/^:$/, '');
    const out = C.fromMarkdown(C.toMarkdown(body)).body;
    if (text(out) !== text(body) && odd++ < 3) check('there and back in Markdown', false, [text(body), C.toMarkdown(body), text(out)]);
  }
  check('there and back in Markdown, all of them', odd === 0, odd);
}
is('plain text', said(C.fromText('Hello\n- one\n  - two\n☐ milk\n☑ eggs\n[x] tea\n\nend\n')), 'Hello|- one|>- two|o milk|+ eggs|+ tea||end');

// ---- HTML -------------------------------------------------------------------------------------------------------------------
const html = (s) => said(C.fromHtml(s).body);
is('from a web page', html('<html><head><title>no</title><style>p{}</style></head><body><h1>Big</h1><p>One <b>bold</b>\n and <i>slanted</i> <a href="https://a.de">link</a></p><p>two<br>three</p><script>alert(1)</script></body></html>'), '# Big|One {b:bold} and {i:slanted} {link:link}|two|three');
is('nested lists', html('<ul><li>one<ul><li>two</li></ul></li><li>three</li></ul><ol><li>x<li>y</ol>'), '- one|>- two|- three|1 x|1 y');
is('from Google Docs', html('<b style="font-weight:normal"><p><span style="font-weight:700">Fat</span><span style="font-weight:400"> thin</span></p><ul><li role="checkbox" aria-checked="true"><p>done</p></li><li aria-checked="false"><p>open</p></li></ul></b>'), '{b:Fat} thin|+ done|o open');
is('bad links are only text', html('<a href="javascript:alert(1)">x</a><a href="&#106;avascript:alert(1)">y</a>'), 'xy');
is('broken HTML', html('a < b <p>c</i></p><b>d <a href="https://a.de'), 'a < b |c|{b:d}'.replace(' |', '|'));
{ const body = [F.say('T', { is: 'h1' }), F.say('a<b>'), F.say('x', { is: 'check', done: 1 }), F.say('y', { is: 'check', in: 1 }), F.say('z', { is: 'bullet' })]; is('there and back in HTML', said(C.fromHtml(C.toHtml(body)).body), said(body)); }
for (const [n, s] of [['quotes', '<a "'.repeat(3e5)], ['tags', '<b>'.repeat(4e5)], ['openings', '<'.repeat(1e6)], ['attributes', `<a ${'x='.repeat(4e5)}`], ['scripts', '<script></script>'.repeat(5e4)], ['comments', '<!--'.repeat(3e5)]]) { const t = performance.now(); C.fromHtml(s); check(`a page of ${n} doesn’t take forever`, performance.now() - t < 1500, performance.now() - t); }
for (const [n, s] of [['stars', '*a '.repeat(3e5)], ['stars in lines', `${'*a '.repeat(6000)}\n`.repeat(10)], ['brackets', '![['.repeat(6000)], ['openings', '[('.repeat(9000)], ['ticks', '`a``'.repeat(5000)]]) { const t = performance.now(); C.fromMarkdown(s); check(`Markdown of ${n} doesn’t take forever`, performance.now() - t < 2500, performance.now() - t); }

// ---- Google Keep ----------------------------------------------------------------------------------------------------------------
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const keep = (o) => JSON.stringify({ color: 'DEFAULT', isTrashed: false, isPinned: false, isArchived: false, title: '', userEditedTimestampUsec: 1700000000000000, createdTimestampUsec: 1600000000000000, ...o });
const page = (cls, inner) => `<?xml version="1.0" ?><!DOCTYPE html><html><head><title>x</title><style>.note{}</style></head><body><div class="note ${cls}"><div class="heading"><div class="meta-icons"><span class="pinned" title="Note pinned"></span></div>Nov 14, 2023, 11:13:20 PM</div>${inner}</div></body></html>`;
{
  const files = [
    ['Takeout/archive_browser.html', '<html><body>Not a note</body></html>'], ['Takeout/Keep/Labels.txt', 'Home\nWork\n'],
    ['Takeout/Keep/Shopping.json', keep({ title: 'Shopping', color: 'YELLOW', isPinned: true, listContent: [{ text: 'Milk', textHtml: '<p><span>Milk</span></p>', isChecked: true }, { text: 'Bread & butter', isChecked: false }], labels: [{ name: 'Home' }] })],
    ['Takeout/Keep/Shopping.html', page('YELLOW', '<div class="title">Shopping</div>')],
    ['Takeout/Keep/Idea.json', keep({ textContent: 'First\nSee https://a.de/x for more', textContentHtml: '<p dir="ltr"><span style="font-weight:700">First</span></p><p><span>See https://a.de/x for more</span></p>', isArchived: true, labels: [{ name: 'Home' }, { name: 'Work' }], attachments: [{ filePath: 'photo1.jpeg', mimetype: 'image/jpeg' }, { filePath: 'gone.png', mimetype: 'image/png' }], annotations: [{ source: 'WEBLINK', title: 'Page', url: 'https://b.de/' }], userEditedTimestampUsec: 1700000001000000, createdTimestampUsec: 1600000001000000 })],
    ['Takeout/Keep/photo1.jpg', PNG], ['Takeout/Keep/Old.json', keep({ textContent: 'thrown away', isTrashed: true })],
    ['Takeout/Keep/Only page.html', page('BLUE', `<div class="title">Only &amp; page</div><div class="content"><ul class="list"><li class="listitem"><span class="bullet">&#9745;</span><span class="text">done it</span></li><li class="listitem"><span class="bullet">&#9744;</span><span class="text">not yet</span></li></ul></div><div class="attachments"><ul><li><img alt="" src="data:image/png;base64,${Buffer.from(PNG).toString('base64')}"></li></ul></div><div class="chips"><span class="chip label"><span class="label-name">Work</span></span></div>`)],
    ['Takeout/Keep/broken.json', '{"title":'], ['Takeout/Keep/other.json', '{"a":1}'],
  ];
  const zip = new Uint8Array(await (await Zip.zip(files.map(([name, data]) => ({ name, data })), { pack: true })).arrayBuffer());
  const g = await C.bring([{ name: 'takeout.zip', get: async () => zip }]), by = Object.fromEntries(g.board.notes.map((n) => [F.nameOfNote(n), n])), labels = (n) => n.labels.map((l) => g.board.labels.get(l)).sort().join();
  check('all notes and nothing else', g.board.notes.length === 4 && g.missed === 1 && g.odd === 2, [Object.keys(by), g.missed, g.odd]);
  const [s, i, o, p] = ['Shopping', 'First', 'thrown away', 'Only & page'].map((k) => by[k]);
  check('a list', said(s.body) === '+ Milk|o Bread & butter' && s.color === 'sand' && s.pin === 1 && labels(s) === 'Home' && s.made === 1600000000000 && s.at === 1700000000000, s);
  check('text with a picture, a link and labels', said(i.body) === '{b:First}|See https://a.de/x for more|{link:Page}' && i.away === 1 && labels(i) === 'Home,Work' && i.media.length === 1 && g.board.pics.size === 1, [i, said(i.body)]);
  check('one in the trash', o.gone > 0);
  check('one that is only a web page', said(p.body) === '+ done it|o not yet' && p.color === 'sky' && p.media.length === 1 && labels(p) === 'Work' && p.at > 1.6e12, [p, said(p.body)]);
  const twice = C.addAll(C.addAll(F.make(), g.board).board, (await C.bring([{ name: 'takeout.zip', get: async () => zip }])).board);
  check('the same takeout again adds nothing', twice.had === 4 && !twice.ids.length && twice.board.notes.length === 4);
  check('as Drive asks for it', back(await N.imports.zip(zip, 'takeout')).notes.length === 4 && back(await N.imports.json(bytes(files[2][1]), 'x')).notes[0].title === 'Shopping');
  await refuses('a zip that isn’t one', () => N.imports.zip(bytes('PK nothing'), 'x'), /zip/);
}
// ---- large takeouts ------------------------------------------------------------------------------------------------------------------
{
  // A zip of 6 GB with photos in front of the notes. The photos are one piece of memory many times, and nobody ever reads them.
  const LE = (...l) => { const b = Buffer.alloc(l.reduce((n, [k]) => n + k, 0)); let at = 0; for (const [k, v] of l) { if (k === 8) b.writeBigUInt64LE(BigInt(v), at); else b.writeUIntLE(v, at, k); at += k; } return b; };
  const { crc32, deflateRawSync } = need('node:zlib'), BIG = 0xffffffff, block = new Blob([new Uint8Array(1 << 26)]);
  function large(files, between) {
    const parts = [], index = [];
    let at = 0;
    const put = (b) => { parts.push(b); at += b.size ?? b.length; };
    for (const [name, data] of files) {
      const n = Buffer.from(name), raw = Buffer.from(data ?? ''), photo = data === undefined, body = photo ? null : deflateRawSync(raw), size = photo ? between : raw.length, packed = photo ? between : body.length, from = at;
      put(LE([4, 0x04034b50], [2, 45], [2, 0x800], [2, photo ? 0 : 8], [4, 0], [4, crc32(raw)], [4, photo ? BIG : packed], [4, photo ? BIG : size], [2, n.length], [2, 0])); put(n);
      if (photo) for (let k = 0; k < between; k += block.size) put(block); else put(body);
      const wide = [...(photo ? [[8, size], [8, packed]] : []), ...(from >= BIG ? [[8, from]] : [])];
      index.push(LE([4, 0x02014b50], [2, 45], [2, 45], [2, 0x800], [2, photo ? 0 : 8], [4, 0], [4, crc32(raw)], [4, photo ? BIG : packed], [4, photo ? BIG : size], [2, n.length], [2, wide.length ? 4 + wide.length * 8 : 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, from >= BIG ? BIG : from]), n, ...(wide.length ? [LE([2, 1], [2, wide.length * 8], ...wide)] : []));
    }
    const start = at; index.forEach(put); const end = at;
    put(LE([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, files.length], [8, files.length], [8, end - start], [8, start])); put(LE([4, 0x07064b50], [4, 0], [8, end], [4, 1])); put(LE([4, 0x06054b50], [2, 0], [2, 0], [2, 0xffff], [2, 0xffff], [4, BIG], [4, BIG], [2, 0]));
    return file(parts);
  }
  /** Node has no Blob of more than 4 GB, so this one gives real ones for its slices. */
  const file = (parts) => { const at = [0]; for (const p of parts) at.push(at.at(-1) + (p.size ?? p.length)); const size = at.at(-1); return { size, slice: (a, z = size) => { a = Math.min(a, size); z = Math.min(z, size); return new Blob(parts.flatMap((p, i) => (at[i + 1] <= a || at[i] >= z ? [] : [p.slice(Math.max(0, a - at[i]), Math.min(at[i + 1], z) - at[i])]))); } }; };
  const big = large([['Takeout/Google Photos/a.mp4'], ['Takeout/Google Photos/a.json', keep({ title: 'not a note of Keep' })], ['Takeout/Keep/A.json', keep({ title: 'Behind 6 GB' })]], 96 * block.size), t = Date.now();
  const got = await C.bring([{ name: 'takeout.zip', blob: big, get: () => { throw new Error('read as a whole'); } }]);
  check('a takeout of 6 GB, where only Keep is looked at', big.size > 6e9 && got.board.notes.map((n) => n.title).join() === 'Behind 6 GB' && !got.odd && Date.now() - t < 3000, [big.size, got.board.notes, Date.now() - t]);
  await refuses('one that was cut off says what to do', () => C.bring([{ name: 'x.zip', blob: file([big.slice(0, 1e9)]) }]), /download it again/);
  await refuses('and so does a .tgz', () => C.bring([{ name: 'takeout-001.tgz', blob: new Blob(['x']) }]), /ask google for a \.zip/i);
  // A damaged file in it is left out and counted, and the rest comes in.
  const two = Buffer.from(await (await Zip.zip([['Keep/A.json', keep({ title: 'whole' })], ['Keep/B.json', keep({ title: 'broken' })]].map(([name, data]) => ({ name, data })))).arrayBuffer());
  two[two.indexOf('"broken"') + 2] ^= 1;
  const part = await C.bring([{ name: 'x.zip', get: async () => two }]);
  check('a damaged file is counted', part.board.notes.length === 1 && part.odd === 1, part);
  // The pictures of the newest notes come in first, up to what fits.
  const pics = Array.from({ length: 6 }, (_, i) => { const p = Buffer.concat([PNG, Buffer.alloc(1000, i)]); return p; }), files = pics.flatMap((p, i) => [[`Keep/${i}.json`, keep({ title: `n${i}`, createdTimestampUsec: 16e14 + i * 1e9, attachments: [{ filePath: `p${i}.png` }] })], [`Keep/p${i}.png`, p]]).map(([name, data]) => ({ name, get: async () => new Uint8Array(Buffer.from(data)) }));
  const some = await C.bring(files, undefined, { most: 2 * pics[0].length + 10 });
  check('pictures over the most are counted, those of the oldest notes', some.over === 4 && some.missed === 0 && some.board.notes.map((n) => `${n.title}:${n.media.length}`).join() === 'n5:1,n4:1,n3:0,n2:0,n1:0,n0:0', [some.over, some.board.notes.map((n) => [n.title, n.media.length])]);
  check('it can be stopped', (await C.bring(files, undefined, { stop: () => true })) === null);
  // Dividing, at random.
  const HOME = E.label(F.make(), 'Home').id;
  let seed = 5, wrong = 0, most = 0;
  const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
  for (let k = 0; k < 400; k++) {
    const make = (n, p) => { const pics = new Map(Array.from({ length: 1 + rnd(12) }, (_, i) => [`${p % 2 ? 's' : 'p' + p}${i}`, { type: 'image/png', bytes: new Uint8Array(1 + (p % 2 ? i * 70 : rnd(900))) }])), ids = [...pics.keys()]; return F.make({ labels: new Map([[HOME, 'Home']]), pics, notes: Array.from({ length: n }, (_, i) => F.note({ id: `${p}${i}`, title: 'x'.repeat(rnd(300)), labels: rnd(2) ? [HOME] : [], media: Array.from({ length: rnd(5) }, () => ids[rnd(ids.length)]).filter((x, i, l) => l.indexOf(x) === i).map((pic) => ({ pic, w: 1, h: 1 })) })) }); };
    const mine = make(rnd(4), 1), part = make(rnd(30), rnd(2) ? 3 : 2), full = Math.max(2000, C.weight(mine)), r = C.spread(mine, part, full), all = [r.board, ...r.rest], notes = all.flatMap((b) => b.notes);
    most = Math.max(most, all.length);
    if (all.some((b) => C.weight(b) > full) || notes.length !== mine.notes.length + part.notes.length || notes.slice(mine.notes.length).some((n, i) => n.id !== part.notes[i].id) || r.rest.some((b) => !b.notes.length)
      || notes.slice(mine.notes.length).reduce((s, n, i) => s + part.notes[i].media.length - n.media.length, 0) !== r.cut || all.some((b) => b.notes.some((n) => n.media.some((m) => !b.pics.has(m.pic)) || n.labels.some((l) => b.labels.get(l) !== 'Home')))) wrong++;
  }
  check('no board is too large, and no note is lost or in another order', !wrong && most > 4, [wrong, most]);
  const b = F.make({ pics: new Map([['p', { type: 'image/png', bytes: PNG }]]), notes: [F.note({ id: 'a', title: 'x', media: [{ pic: 'p', w: 1, h: 1 }] }), F.note({ id: 'b', media: [{ pic: 'p', w: 1, h: 1 }] }), F.note({ id: 'c', title: 'y' })] }), no = C.pictureless(b);
  check('without pictures', no.left === 2 && no.part.notes.map((n) => n.id).join() === 'a,c' && !no.part.pics.size, no);
}
// ---- out and in again --------------------------------------------------------------------------------------------------------------
{
  const pic = F.nameOf(PNG), labels = new Map([['l1', 'Home, "sweet"'], ['l2', 'Work']]);
  const b = F.make({ labels, pics: new Map([[pic, { type: 'image/png', bytes: PNG }]]), notes: [
    F.note({ title: 'Shopping / list', labels: ['l1', 'l2'], color: 'moss', pin: 1, made: 1600000000000, at: 1700000000000, remind: { at: '2027-01-02T09:00', every: 'week' }, body: [F.say('Milk', { is: 'check', done: 1 }), F.say('Bread', { is: 'check', in: 1 }), F.say(''), F.say('and *more*')] }),
    F.note({ body: [F.say('no title'), F.say('---')], away: 1, media: [{ pic, w: 1, h: 1, alt: 'dot' }, { draw: 'd1', w: 100, h: 50, strokes: ['red 4 1 1 5 5 3 -2'] }], made: 1500000000000, at: 1500000000000 }), F.note({ title: 'gone', gone: 5 })] });
  const zip = new Uint8Array(await (await N.exports.zip(F.write(b))).arrayBuffer()), names = [...(await Zip.unzip(zip)).keys()].sort();
  is('the files in a zip', names, ['Archive/no title.md', `Pictures/${pic}.png`, 'Pictures/d1.svg', 'Shopping list.md'].sort());
  const one = back(await N.imports.zip(zip, 'x')), [s, n] = ['Shopping / list', ''].map((t) => one.notes.find((x) => x.title === t));
  check('a zip comes back whole', one.notes.length === 2 && said(s.body) === '+ Milk|>o Bread||and *more*' && s.pin && s.color === 'moss' && s.remind.every === 'week' && s.made === 1600000000000 && s.labels.map((l) => one.labels.get(l)).sort().join('|') === 'Home, "sweet"|Work' && n?.away && n.media.length === 1 && n.media[0].alt === 'dot' && said(n.body) === 'no title|---', [one.notes, [...one.labels]]);
  const text = await (await N.exports.md(F.write(b))).text(), two = back(await N.imports.md(bytes(text), 'Notes'));
  check('and so does one Markdown file', two.notes.length === 2 && two.notes.some((x) => x.title === 'Shopping / list' && said(x.body) === said(s.body)) && two.notes.some((x) => said(x.body) === 'no title|---'), [text, two.notes]);
  const plain = back(await N.imports.txt(bytes('one\r\ntwo https://a.de'), 'My text'));
  check('a text file', plain.notes[0].title === 'My text' && said(plain.notes[0].body) === 'one|two {link:https://a.de}', plain.notes);
}

// ---- changing lines ------------------------------------------------------------------------------------------------------------------------
{
  const L = (id, t, a) => F.row(id, F.shape(a), t ? [F.run(t)] : []), k = (a) => ({ is: 'check', ...a }), body = [L('a', 'one', k()), L('b', 'two', k({ in: 1 })), L('c', 'three', k({ done: 1 })), L('d', 'four', k()), L('e', 'text')];
  const ids = (l) => l.map((x) => x.id || `(${x.fold})`).join('');
  is('ticked ones go below', [ids(E.shown(body)), ids(E.shown(body, true))], ['abd(1)ce', 'abd(1)e']);
  is('ticking takes what is under it along', said(E.tick(body, 'a')), '+ one|>+ two|+ three|o four|text');
  is('unticking opens what it is under', said(E.tick(E.tick(body, 'a'), 'b')), 'o one|>o two|+ three|o four|text');
  is('enter in a list', said(E.split(body, E.caret('d', 2)).body), 'o one|>o two|+ three|o fo|o ur|text');
  is('enter in an empty item ends it', said(E.split([L('a', '', k())], E.caret('a')).body), '');
  is('backspace joins items', said(E.erase(body, E.caret('d', 0), -1).body), 'o one|>o twofour|+ three|text');
  is('and moves an indented one out first', said(E.erase(body, E.caret('b', 0), -1).body), 'o one|o two|+ three|o four|text');
  is('deleting over lines, as they are on the screen', said(E.remove(body, { a: { id: 'b', at: 1 }, h: { id: 'c', at: 2 } }).body), 'o one|>o tree|text');
  is('moving takes what is under it along', said(E.move(body, 'a', { after: 'd' })), '+ three|o four|o one|>o two|text');
  is('moving one step down', said(E.shift(body, E.caret('a'), 1).body), '+ three|o four|o one|>o two|text');
  is('text to a list and back', [said(E.setKind([L('a', 'x'), L('b', 'y'), L('c', ''), L('d', 'z')], E.caret('b'), 'check').body), said(E.setKind(body, E.caret('a'), 'check').body)], ['o x|o y||z', 'one|two|three|four|text']);
  is('marks while typing', said(E.inline([L('a', 'so **very** ')], { id: 'a', at: 11 }).body), 'so {b:very} ');
  check('no marks in a name', !E.inline([L('a', 'snake_case_')], { id: 'a', at: 11 }));
  is('emoji are one letter', E.erase([L('a', 'x👩‍👩‍👧')], E.caret('a', 9), -1).body[0].runs[0].t, 'x');
}
// ---- finding and reminders -------------------------------------------------------------------------------------------------------------------
{
  const b = F.make({ labels: new Map([['l1', 'Küche']]), notes: [F.note({ id: 'a', title: 'Crème brûlée', labels: ['l1'] }), F.note({ id: 'b', body: [F.say('İstanbul trip', { is: 'check' })], away: 1 }), F.note({ id: 'c', title: 'creme', gone: 5 }), F.note({ id: 'd', title: 'x', pin: 1, remind: { at: '2026-01-01T09:00' } })] });
  const find = (o) => S.groups(b, { ...S.start(), ...o }, new Date(2026, 5, 1)).map((g) => `${g.key}:${g.notes.map((n) => n.id)}`).join(' ');
  is('finding', [find({}), find({ q: 'creme BRU' }), find({ q: 'kuche' }), find({ q: 'trip' }), find({ kind: 'check' }), find({ view: 'remind' }), find({ view: 'gone' }), find({ view: 'away' }), find({ view: 'label', label: 'l1' }), find({ kind: 'remind' })], ['pin:d notes:a', 'notes:a', 'notes:a', 'away:b', 'away:b', 'due:d', 'gone:c', 'away:b', 'notes:a', 'pin:d']);
  is('where the words are', S.marks('Crème brûlée', S.terms('eme br le')), [[2, 5], [6, 8], [9, 11]]);
  const at = (every, from, now) => S.next({ at: from, every }, new Date(...now));
  is('what comes again', [at('day', '2026-03-01T09:00', [2026, 2, 5, 10]), at('week', '2026-03-02T09:00', [2026, 2, 20]), at('month', '2026-01-31T09:00', [2026, 1, 2]), at('month', '2026-01-31T09:00', [2026, 2, 1]), at('year', '2024-02-29T09:00', [2025, 5, 1]), at('day', '1999-01-01T00:00', [2026, 0, 1, 1])], ['2026-03-06T09:00', '2026-03-23T09:00', '2026-02-28T09:00', '2026-03-31T09:00', '2026-02-28T09:00', '2026-01-02T00:00']);
  check('the same label is the same everywhere', E.label(F.make(), 'Home').id === E.label(F.make(), ' home ').id);
}
console.log(`== convert: ${bad} bad of ${checks} checks`);
process.exit(bad ? 1 : 0);
