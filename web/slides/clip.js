// What goes to the clipboard and what comes from it, and pictures as they are picked. The markup of others is read by Docs, in a
// document of its own that never runs or loads anything, and only words, emphasis, lists and safe links are taken over.
'use strict';
(() => {
  const F = Slides.format, E = F.edit, OURS = 'application/x-allodial-slides';
  const safe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const words = (runs) => runs.map((r) => { const { a } = r, tags = [a.bold && 'b', a.slant && 'i', a.u && 'u', a.s && 's', a.up === 'super' && 'sup', a.up === 'sub' && 'sub'].filter(Boolean); let s = safe(r.t).replace(/\n/g, '<br>'); for (const t of tags) s = `<${t}>${s}</${t}>`; return a.link && a.link[0] !== '#' ? `<a href="${safe(a.link)}">${s}</a>` : s; }).join('');
  /** Text as markup for other programs. */
  function html(blocks) {
    let out = '', open = [];
    const upTo = (n) => { while (open.length > n) out += `</li></${open.pop()}>`; };
    for (const b of blocks) {
      if (b.kind === 'table') { upTo(0); out += `<table>${b.rows.map((r) => `<tr>${r.cells.map((c) => `<td>${html(c)}</td>`).join('')}</tr>`).join('')}</table>`; continue; }
      if (!b.a.list) { upTo(0); out += `<p>${words(b.runs) || '<br>'}</p>`; continue; }
      const deep = (b.a.level || 0) + 1, tag = b.a.list === 'number' ? 'ol' : 'ul';
      if (open.length >= deep) { upTo(deep); if (open[deep - 1] === tag) out += '</li><li>'; else { upTo(deep - 1); } }
      while (open.length < deep) { out += `<${tag}><li>`; open.push(tag); }
      out += words(b.runs);
    }
    upTo(0);
    return out;
  }
  /** The look of a letter in Docs, or in a web page, as one here. Sizes and colours belong to where it came from, so they stay behind. */
  const from = (a) => F.look({ bold: a.b, slant: a.i, u: a.u, s: a.s, up: a.up, link: a.link?.[0] === '#' ? undefined : a.link, face: a.code ? 'mono' : undefined });
  const para = (b) => F.para(F.newId(), F.shape({ list: b.a.list === 'check' ? 'bullet' : b.a.list, level: b.a.level, align: b.a.align }), F.docs.join(b.runs.filter((r) => !r.o).map((r) => F.run(r.t, from(r.a)))));
  const cell = (l) => { const out = l.filter((b) => b.kind === 'p').map(para); return out.length ? out : [para({ a: {}, runs: [] })]; };
  const readHtml = (source) => { try { return Docs.read.html(source); } catch { return { blocks: [], pics: new Map() }; } };
  /** Only the words, with tables as lines. */
  function blocks(source) {
    const out = readHtml(source).blocks.flatMap((b) => (b.kind === 'table' ? b.rows.map((r) => F.para(F.newId(), F.docs.NORMAL, F.docs.join(...r.cells.map((c, i) => [...(i ? [F.run('\t')] : []), ...cell(c).flatMap((p) => p.runs)])))) : b.kind === 'p' ? [para(b)] : []));
    while (out.length > 1 && !out[out.length - 1].runs.length) out.pop();
    return out;
  }
  /** A table of a spreadsheet or a web page, if that is all there is. */
  function table(source) {
    const { blocks: l } = readHtml(source), t = l.find((b) => b.kind === 'table');
    if (!t || l.some((b) => b !== t && b.kind === 'p' && F.docs.plain(b.runs).trim()) || t.rows.length > 60 || t.cols.length > 30) return null;
    return { id: 'table', kind: 'table', a: F.table({ head: 1, lines: 'rows' }), cols: t.cols.map((c) => ({ id: c.id, w: c.w, a: F.docs.col({}) })), rows: t.rows.map((r) => ({ id: r.id, a: F.row({}), looks: Object.fromEntries(Object.entries(r.looks || {}).filter(([, a]) => a.of).map(([k, a]) => [k, F.cell({ of: a.of })])), cells: r.cells.map(cell) })) };
  }

  const base64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const unbase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  const MOST = 3840;
  /** A picture that somebody picked, as { bytes, type, w, h }. One that is very large is made smaller, and an unusual kind becomes a usual one. */
  async function picture(file) {
    const bytes = new Uint8Array(await file.arrayBuffer()), p = F.docs.picture(bytes), no = () => new Error('This kind of picture can’t be shown here.');
    if (p && p.w && p.h && Math.max(p.w, p.h) <= MOST && bytes.length < 12e6) return { bytes, ...p };
    if (/svg/.test(file.type) || /\.svg$/i.test(file.name || '')) return drawing(file, no);
    let map;
    try { map = await createImageBitmap(file); } catch { throw no(); }
    return paint(map, map.width, map.height, p?.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', no);
  }
  async function paint(map, width, height, type, no) {
    const k = Math.min(1, 2800 / Math.max(width, height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width * k)); c.height = Math.max(1, Math.round(height * k));
    c.getContext('2d').drawImage(map, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => { try { c.toBlob(r, type, 0.9); } catch { r(null); } });
    if (!blob) throw no();
    const out = new Uint8Array(await blob.arrayBuffer());
    return { bytes: out, ...F.docs.picture(out) };
  }
  /** A drawing of lines becomes a picture of dots. As a picture it can't run or load anything. */
  async function drawing(file, no) {
    const url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' })), img = new Image();
    try { await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; }); const w = img.naturalWidth || 800, h = img.naturalHeight || 600, k = Math.max(1, 1600 / Math.max(w, h)); return await paint(img, w * k, h * k, 'image/png', no); } catch { throw no(); } finally { URL.revokeObjectURL(url); }
  }

  Slides.clip = { OURS, html, blocks, table, base64, unbase64, picture };
})();
