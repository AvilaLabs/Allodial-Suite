// A deck as a PowerPoint file. The theme, the layouts and the places for text become real ones, so the file can be worked on there
// as well. What PowerPoint doesn't have is listed in `missed` of the file that comes out.
'use strict';
(() => {
  const S = typeof module !== 'undefined' ? require('./format.js') : Slides;
  if (typeof module !== 'undefined') { require('./edit.js'); require('./forms.js'); }
  const F = S.format, X = S.edit, T = S.themes, G = S.forms, D = F.docs;
  const zipper = () => (typeof Zip !== 'undefined' ? Zip : require('../zip.js'));
  const e = (n) => Math.round((n || 0) * 12700), esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.';
  const SCHEME = { bg: 'bg1', ink: 'tx1', soft: 'bg2', dim: 'tx2', a1: 'accent1', a2: 'accent2', a3: 'accent3', a4: 'accent4', a5: 'accent5', a6: 'accent6' };
  const FONT = { sans: 'Inter', serif: 'Georgia', mono: 'Courier New' }, font = (f) => esc(FONT[f] || f);
  const PH = { title: 'type="title"', subtitle: 'type="subTitle" idx="1"', body: 'type="body" idx="1"', body2: 'type="body" idx="2"', body3: 'type="body" idx="3"', body4: 'type="body" idx="4"', caption: 'type="body" idx="13"', picture: 'type="pic" idx="10"', picture2: 'type="pic" idx="11"', date: 'type="dt" sz="half" idx="20"', footer: 'type="ftr" sz="quarter" idx="21"', number: 'type="sldNum" sz="quarter" idx="22"' };
  const ANGLES = { pie: [0, 1], chord: [0, 1], arc: [0, 1], blockArc: [0, 1] }, SITES = { rect: 1, roundRect: 1, diamond: 1, ellipse: 2 };

  /** One part of the file: what it says and what it points to. */
  class Part {
    constructor(w, path) { Object.assign(this, { w, path, rels: [], ids: 1, see: 1 }); }
    rel(type, target, outside) { const had = this.rels.find((r) => r.type === type && r.target === target); if (had) return had.id; const id = 'rId' + (this.rels.length + 1); this.rels.push({ id, type, target, outside }); return id; }
    colour(v, clear = 0) { const alpha = Math.round((1 - clear / 100) * this.see * 1e5), in_ = alpha < 1e5 ? `<a:alpha val="${alpha}"/>` : ''; return SCHEME[v] ? `<a:schemeClr val="${SCHEME[v]}">${in_}</a:schemeClr>` : `<a:srgbClr val="${T.colour(this.w.deck, v).slice(1).toUpperCase()}">${in_}</a:srgbClr>`; }
    fill(f, clear) {
      if (!f || f === 'none') return '<a:noFill/>';
      if (!Array.isArray(f)) return `<a:solidFill>${this.colour(f, clear)}</a:solidFill>`;
      return `<a:gradFill rotWithShape="1"><a:gsLst>${f.slice(1).map((c, i, l) => `<a:gs pos="${Math.round(i / (l.length - 1) * 1e5)}">${this.colour(c, clear)}</a:gs>`).join('')}</a:gsLst><a:lin ang="${((f[0] - 90 + 360) % 360) * 60000}" scaled="0"/></a:gradFill>`;
    }
    line(a, usual) {
      const c = a.stroke || usual, t = a.thick ?? 1.5;
      if (!c || c === 'none' || !t) return '<a:ln><a:noFill/></a:ln>';
      const end = (k, n) => (a[k] === 'arrow' ? `<a:${n} type="triangle"/>` : a[k] === 'dot' ? `<a:${n} type="oval"/>` : '');
      return `<a:ln w="${e(t)}"${a.dash === 'dot' ? ' cap="rnd"' : ''}><a:solidFill>${this.colour(c)}</a:solidFill>${a.dash ? `<a:prstDash val="${a.dash === 'dot' ? 'sysDot' : 'dash'}"/>` : ''}<a:round/>${end('start', 'headEnd')}${end('end', 'tailEnd')}</a:ln>`;
    }
    link(to) {
      if (!to) return '';
      if (to[0] === '#') { const i = this.w.deck.slides.findIndex((s) => s.id === to.slice(1)); return i < 0 || this.path.startsWith('ppt/notes') ? '' : `<a:hlinkClick r:id="${this.rel('slide', `../slides/slide${i + 1}.xml`)}" action="ppaction://hlinksldjump"/>`; }
      const url = D.link(to);
      return url ? `<a:hlinkClick r:id="${this.rel('hyperlink', url, true)}"/>` : '';
    }

    // ---- text -------------------------------------------------------------------------------------------------------------

    /** `s` is how the text looks by itself. With `role` the layout says so already, and only what differs is written. */
    run(r, s, p, role) {
      const a = r.a, size = a.pt || T.sizeAt(s, p.a.level), bold = a.bold ?? (s.weight >= 600 ? 1 : 0), slant = a.slant ?? (s.i ? 1 : 0), face = a.face || s.face, ink = a.ink || s.ink, all = !role;
      const at = [all || a.pt ? `sz="${Math.round(size * 100)}"` : '', all || a.bold !== undefined ? `b="${bold}"` : '', all || a.slant !== undefined ? `i="${slant}"` : '', a.u || s.u ? 'u="sng"' : '', a.s ? 'strike="sngStrike"' : '', a.up ? `baseline="${a.up === 'super' ? 30000 : -25000}"` : '', all && s.upper ? 'cap="all"' : '', all && s.track ? `spc="${Math.round(s.track * size * 100)}"` : ''].filter(Boolean).join(' ');
      const pr = (n) => `<a:${n} lang="en-US"${at ? ' ' + at : ''}>${all || a.ink || a.mark || this.see < 1 ? `<a:solidFill>${this.colour(a.mark && !a.ink ? '#111111' : ink)}</a:solidFill>` : ''}${a.mark ? `<a:highlight><a:srgbClr val="${a.mark.slice(1).toUpperCase()}"/></a:highlight>` : ''}${all || a.face ? `<a:latin typeface="${face === this.w.body ? '+mn-lt' : face === this.w.head ? '+mj-lt' : font(face)}"/>` : ''}${this.link(a.link)}</a:${n}>`;
      return r.t.split('\n').map((t, i) => `${i ? `<a:br>${pr('rPr')}</a:br>` : ''}${t ? `<a:r>${pr('rPr')}<a:t>${esc(t)}</a:t></a:r>` : ''}`).join('');
    }
    paras(text, s, role) {
      const base = F.edit.numbers ? F.edit.numbers(text) : new Map();
      return text.map((p) => {
        const a = p.a, size = p.runs[0]?.a.pt || T.sizeAt(s, a.level), deep = (a.level || 0) + (a.list ? 1 : 0), step = 1.15 * size, all = !role, al = a.align || (all ? s.align : null), above = a.above ?? s.above, below = a.below ?? s.below, line = a.line || s.line, first = /^(\d+)\.$/.exec(base.get(p.id) || '')?.[1];
        const at = [`marL="${e(deep * step)}" indent="${a.list ? -e(step) : 0}"`, a.level ? `lvl="${a.level}"` : '', al ? `algn="${{ left: 'l', center: 'ctr', right: 'r', justify: 'just' }[al]}"` : ''].filter(Boolean).join(' ');
        const gaps = `${all || a.line ? `<a:lnSpc><a:spcPct val="${Math.round(line / 1.2 * 1e5)}"/></a:lnSpc>` : ''}${all || a.above !== undefined ? `<a:spcBef><a:spcPts val="${Math.round(above * 100)}"/></a:spcBef>` : ''}${all || a.below !== undefined ? `<a:spcAft><a:spcPts val="${Math.round(below * 100)}"/></a:spcAft>` : ''}`;
        const sign = a.list === 'number' ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"${a.start > 1 ? ` startAt="${a.start}"` : ''}/>` : a.list ? `<a:buFont typeface="Arial"/><a:buChar char="${esc(a.sign || (a.level % 2 ? '–' : '•'))}"/>` : '<a:buNone/>';
        void first;
        const endSize = p.runs.length ? '' : `<a:endParaRPr lang="en-US"${all ? ` sz="${Math.round(size * 100)}"` : ''}/>`;
        return `<a:p><a:pPr ${at}>${gaps}${a.list ? `<a:buClr>${this.colour(s.dot || s.ink)}</a:buClr>` : ''}${sign}</a:pPr>${p.runs.map((r) => this.run(r, s, p, role)).join('')}${endSize}</a:p>`;
      }).join('');
    }
    bodyPr(s, k, more = '') { const [l, t, r, b] = s.pad; return `<a:bodyPr wrap="square" lIns="${e(l)}" tIns="${e(t)}" rIns="${e(r)}" bIns="${e(b)}" rtlCol="0" anchor="${{ top: 't', middle: 'ctr', bottom: 'b' }[s.across]}"${more}>${s.fit === 'shrink' ? (k < 1 ? `<a:normAutofit fontScale="${Math.round(k * 1e5)}"/>` : '<a:normAutofit/>') : s.fit === 'grow' ? '<a:spAutoFit/>' : '<a:noAutofit/>'}</a:bodyPr>`; }
    /** The styles of a place for text in a layout, for all nine levels. */
    levels(s) {
      return Array.from({ length: 9 }, (_, i) => { const size = T.sizeAt(s, i), list = s.list; return `<a:lvl${i + 1}pPr marL="${e((list ? i + 1 : i) * 1.15 * size)}" indent="${list ? -e(1.15 * size) : 0}" algn="${{ left: 'l', center: 'ctr', right: 'r', justify: 'just' }[s.align]}"><a:lnSpc><a:spcPct val="${Math.round(s.line / 1.2 * 1e5)}"/></a:lnSpc><a:spcBef><a:spcPts val="${Math.round(s.above * 100)}"/></a:spcBef><a:spcAft><a:spcPts val="${Math.round(s.below * 100)}"/></a:spcAft>${list ? `<a:buClr>${this.colour(s.dot)}</a:buClr>${list === 'number' ? '<a:buAutoNum type="arabicPeriod"/>' : '<a:buFont typeface="Arial"/><a:buChar char="•"/>'}` : '<a:buNone/>'}<a:defRPr sz="${Math.round(size * 100)}" b="${s.weight >= 600 ? 1 : 0}" i="${s.i ? 1 : 0}"${s.u ? ' u="sng"' : ''}${s.upper ? ' cap="all"' : ''}${s.track ? ` spc="${Math.round(s.track * size * 100)}"` : ''}><a:solidFill>${this.colour(s.ink)}</a:solidFill><a:latin typeface="${s.face === this.w.head ? '+mj-lt' : s.face === this.w.body ? '+mn-lt' : font(s.face)}"/></a:defRPr></a:lvl${i + 1}pPr>`; }).join('');
    }

    // ---- objects --------------------------------------------------------------------------------------------------------------

    xfrm([x, y, w, h], { turn, flip = '' } = {}, tag = 'a') { return `<${tag}:xfrm${turn ? ` rot="${Math.round(turn * 60000)}"` : ''}${flip.includes('h') ? ' flipH="1"' : ''}${flip.includes('v') ? ' flipV="1"' : ''}><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${Math.max(0, e(w))}" cy="${Math.max(0, e(h))}"/></${tag}:xfrm>`; }
    geometry(a) {
      if (a.form === 'path') {
        const open = !a.path?.includes('Z'), d = (a.path || 'M0 0L1000 0L1000 1000L0 1000Z').match(/[MLCQZ][^MLCQZ]*/g).map((c) => { const n = (c.slice(1).match(/-?[\d.]+/g) || []).map((v) => Math.round(v * 100)), pts = []; for (let i = 0; i + 1 < n.length; i += 2) pts.push(`<a:pt x="${n[i]}" y="${n[i + 1]}"/>`); const each = { M: ['moveTo', 1], L: ['lnTo', 1], C: ['cubicBezTo', 3], Q: ['quadBezTo', 2] }[c[0]]; if (!each) return '<a:close/>'; let out = ''; for (let i = 0; i + each[1] <= pts.length; i += each[1]) out += `<a:${i && c[0] === 'M' ? 'lnTo' : each[0]}>${pts.slice(i, i + each[1]).join('')}</a:${i && c[0] === 'M' ? 'lnTo' : each[0]}>`; return out; }).join('');
        return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="100000" h="100000"${open ? ' fill="none"' : ''}>${d}</a:path></a:pathLst></a:custGeom>`;
      }
      const f = G.FORMS[a.form] || G.FORMS.rect, adj = a.adj ? G.adjOf(f, a.adj) : [], turns = ANGLES[f.name] || [];
      return `<a:prstGeom prst="${f.name}"><a:avLst>${adj.map((v, i) => `<a:gd name="${f.adj.length > 1 ? 'adj' + (i + 1) : 'adj'}" fmla="val ${Math.round(v * (turns.includes(i) ? 60000 : 1e5))}"/>`).join('')}</a:avLst></a:prstGeom>`;
    }
    name(o) { const id = this.names.get(o.id); return `<p:cNvPr id="${id}" name="${esc((o.a.name || `${{ text: 'Text', shape: 'Shape', line: 'Line', pic: 'Picture', table: 'Table' }[o.kind]} ${id}`).slice(0, 200))}"${o.a.alt ? ` descr="${esc(o.a.alt)}"` : ''}>${this.link(o.a.link)}</p:cNvPr>`; }
    shade(a) { return a.shade ? '<a:effectLst><a:outerShdw blurRad="76200" dist="38100" dir="5400000" algn="t" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="28000"/></a:srgbClr></a:outerShdw></a:effectLst>' : ''; }
    async object(o, slide) {
      const { deck } = this.w, a = o.a, box = T.boxOf(deck, slide, o), roles = T.layoutOf(deck, slide).roles, ph = a.role && roles[a.role] && PH[a.role] ? `<p:ph ${a.role === 'title' && T.layoutOf(deck, slide).a.kind === 'title' ? 'type="ctrTitle"' : PH[a.role]}/>` : '', nv = `<p:nvPr>${ph}</p:nvPr>`, lock = a.lock ? '<a:spLocks noMove="1" noResize="1"/>' : '';
      this.see = (a.see ?? 100) / 100;
      try {
        if (o.kind === 'text' || o.kind === 'shape') {
          const s = T.styleOf(deck, slide, o), shape = o.kind === 'shape', pad = s.pad, k = s.fit === 'shrink' && F.wordsOf(o) ? this.w.scale(slide, o) : 1, look = shape || a.fill || a.stroke, open = shape && G.FORMS[a.form]?.open;
          const pr = `<p:spPr>${o.box || !ph || a.turn ? this.xfrm(box, { turn: a.turn, flip: shape ? a.flip : '' }) : ''}${shape || !ph ? this.geometry(shape ? a : { form: 'rect' }) : ''}${look ? (open ? '<a:noFill/>' : this.fill(a.fill, a.clear)) + this.line({ ...a, start: undefined, end: undefined }, open ? 'ink' : undefined) : ph ? '' : '<a:noFill/>'}${this.shade(a)}</p:spPr>`;
          return `<p:sp><p:nvSpPr>${this.name(o)}<p:cNvSpPr${shape || ph ? '' : ' txBox="1"'}>${lock}</p:cNvSpPr>${nv}</p:nvSpPr>${pr}<p:txBody>${this.bodyPr({ ...s, pad }, k, shape && a.flip?.includes('v') ? ' rot="10800000"' : '')}<a:lstStyle/>${this.paras(o.text, s, !!ph)}</p:txBody></p:sp>`;
        }
        if (o.kind === 'line') {
          const [p, q] = X.endsOf({ ...o, box }), up = a.tie0 ? a.tie0[1] % 2 === 0 : a.tie1 ? a.tie1[1] % 2 === 0 : a.form === 'v', dx = q[0] - p[0], dy = q[1] - p[1], [x, y, w, h] = box, turned = a.bend && up;
          const at = turned ? this.xfrm([x + w / 2 - h / 2, y + h / 2 - w / 2, h, w], { turn: 90, flip: (dy < 0 ? 'h' : '') + (dx > 0 ? 'v' : '') }) : this.xfrm(box, { flip: a.flip }), form = a.bend === 'elbow' ? 'bentConnector3' : a.bend === 'curve' ? 'curvedConnector3' : 'line';
          const tie = (t, n) => { const to = t && slide.objects.find((s) => s.id === t[0]), k = to && (to.kind === 'shape' ? SITES[to.a.form] : 1); return k ? `<a:${n} id="${this.names.get(t[0])}" idx="${t[1] * k}"/>` : ''; };
          return `<p:cxnSp><p:nvCxnSpPr>${this.name(o)}<p:cNvCxnSpPr>${tie(a.tie0, 'stCxn')}${tie(a.tie1, 'endCxn')}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr>${at}<a:prstGeom prst="${form}"><a:avLst>${a.bend ? `<a:gd name="adj1" fmla="val ${Math.round((a.adj?.[0] ?? 0.5) * 1e5)}"/>` : ''}</a:avLst></a:prstGeom>${this.line(a, 'ink')}${this.shade(a)}</p:spPr></p:cxnSp>`;
        }
        if (o.kind === 'pic') {
          const id = a.pic && await this.picture(a.pic);
          if (!id) return ph ? `<p:sp><p:nvSpPr>${this.name(o)}<p:cNvSpPr/>${nv}</p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>` : '';
          const c = a.crop, blip = `<a:blip r:embed="${id}">${this.see < 1 ? `<a:alphaModFix amt="${Math.round(this.see * 1e5)}"/>` : ''}</a:blip>${c ? `<a:srcRect l="${Math.round(c[3] * 1e5)}" t="${Math.round(c[0] * 1e5)}" r="${Math.round(c[1] * 1e5)}" b="${Math.round(c[2] * 1e5)}"/>` : ''}<a:stretch><a:fillRect/></a:stretch>`;
          return `<p:pic><p:nvPicPr>${this.name(o)}<p:cNvPicPr><a:picLocks noChangeAspect="1"${a.lock ? ' noMove="1" noResize="1"' : ''}/></p:cNvPicPr>${nv}</p:nvPicPr><p:blipFill>${blip}</p:blipFill><p:spPr>${this.xfrm(box, a)}${this.geometry({ form: 'rect', ...a })}${a.stroke ? this.line(a) : ''}${this.shade(a)}</p:spPr></p:pic>`;
        }
        if (o.kind === 'table') return this.table(o, slide, box);
        this.w.miss('Objects made by a newer version');
        return '';
      } finally { this.see = 1; }
    }
    table(o, slide, [x, y, w, h]) {
      const { deck } = this.w, t = o.table, all = F.edit.regionsOf(t), sum = t.cols.reduce((n, c) => n + c.w, 0), on = T.inkOn(deck, T.fillOf(deck, slide)), rule = on === 'bg' ? 'bg~40' : 'dim~60', tall = t.rows.map((r) => r.a.tall || 30);
      if (o.a.turn) this.w.miss('Tables that are turned, which are upright there');
      const edge = (n, c, thick = 1) => (c ? `<a:${n} w="${e(thick)}"><a:solidFill>${this.colour(c)}</a:solidFill></a:${n}>` : `<a:${n} w="0"><a:noFill/></a:${n}>`), last = t.rows.length - 1;
      const cell = (row, r, text, c) => {
        const reach = all?.at[r][c], s = S.cellStyle(deck, slide, o, r, c), look = row.looks?.[t.cols[c].id] || {}, { lines } = t.a, band = lines === 'bands' && r % 2 ? 'dim~90' : null;
        let at = '';
        if (reach) at = `${reach.across > 1 ? ` gridSpan="${reach.across}"` : ''}${reach.down > 1 ? ` rowSpan="${reach.down}"` : ''}`;
        else if (reach === 0) { const of = look.of || [], r0 = t.rows.findIndex((q) => q.id === of[0]), c0 = t.cols.findIndex((q) => q.id === of[1]); at = `${c0 >= 0 && c > c0 ? ' hMerge="1"' : ''}${r0 >= 0 && r > r0 ? ' vMerge="1"' : ''}`; if (!at) at = ' hMerge="1"'; }
        const side = lines ? null : rule, up = lines === 'none' || lines === 'bands' ? null : r === 0 && lines === 'rows' ? null : rule, heading = t.a.head && lines && lines !== 'none', low = heading && r === 0 ? on : lines === 'none' || lines === 'bands' ? null : rule;
        return `<a:tc${at}><a:txBody><a:bodyPr/><a:lstStyle/>${this.paras(text, s, false)}</a:txBody><a:tcPr marL="${e(s.pad[0])}" marR="${e(s.pad[2])}" marT="${e(s.pad[1])}" marB="${e(s.pad[3])}" anchor="${{ top: 't', middle: 'ctr', bottom: 'b' }[s.across]}">${edge('lnL', side)}${edge('lnR', side)}${edge('lnT', heading && r === 1 ? on : up, heading && r === 1 ? 1.5 : 1)}${edge('lnB', r === last && lines === 'rows' ? rule : low, heading && r === 0 ? 1.5 : 1)}${look.paint || band ? this.fill(look.paint || band) : '<a:noFill/>'}</a:tcPr></a:tc>`;
      };
      return `<p:graphicFrame><p:nvGraphicFramePr>${this.name(o)}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${this.xfrm([x, y, w, Math.max(h, tall.reduce((a, b) => a + b, 0))], {}, 'p')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${t.a.head ? ' firstRow="1"' : ''}${t.a.lines === 'bands' ? ' bandRow="1"' : ''}/><a:tblGrid>${t.cols.map((c) => `<a:gridCol w="${e(c.w / sum * w)}"/>`).join('')}</a:tblGrid>${t.rows.map((row, r) => `<a:tr h="${e(tall[r])}">${row.cells.map((q, c) => cell(row, r, q, c)).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    }
    async picture(id) { const path = await this.w.media(id); return path && this.rel('image', `../media/${path}`); }
    /** Objects in their order, and those that lie next to each other in the same group together. */
    async tree(objects, slide, deep = 0) {
      if (!deep) { this.names = new Map(objects.map((o, i) => [o.id, i + 2])); this.ids = objects.length + 60; this.groups = new Map(); }
      let out = '';
      for (let i = 0; i < objects.length;) {
        const g = objects[i].a.group?.[deep];
        if (!g) { out += await this.object(objects[i++], slide); continue; }
        let j = i;
        while (objects[j]?.a.group?.[deep] === g) j++;
        const l = objects.slice(i, j), b = X.boundsOf(this.w.deck, slide, l), id = this.ids++, inner = await this.tree(l, slide, deep + 1), at = `<a:off x="${e(b[0])}" y="${e(b[1])}"/><a:ext cx="${e(b[2])}" cy="${e(b[3])}"/><a:chOff x="${e(b[0])}" y="${e(b[1])}"/><a:chExt cx="${e(b[2])}" cy="${e(b[3])}"/>`;
        if (!deep && l.length > 1) for (const o of l) this.groups.set(o.id, { id, size: l.length });
        out += l.length > 1 ? `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${at}</a:xfrm></p:grpSpPr>${inner}</p:grpSp>` : inner;
        i = j;
      }
      return out;
    }
    sheet(inner) { return `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inner}</p:spTree>`; }
    async ground(fill, pic) {
      const id = pic && await this.picture(pic), q = id && this.w.deck.pics.get(pic), p = q && D.picture(q.bytes), [W, H] = this.w.deck.size;
      if (id) { const a = p.w / p.h, b = W / H, c = Math.round((a > b ? 1 - b / a : 1 - a / b) / 2 * 1e5) || 0; return `<p:bg><p:bgPr><a:blipFill><a:blip r:embed="${id}"/><a:srcRect${a > b ? ` l="${c}" r="${c}"` : ` t="${c}" b="${c}"`}/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>`; }
      return fill ? `<p:bg><p:bgPr>${this.fill(fill)}<a:effectLst/></p:bgPr></p:bg>` : '';
    }
  }

  // ---- motion --------------------------------------------------------------------------------------------------------------------

  function transition({ trans, wait }) {
    if (!trans && !wait) return '';
    const adv = wait ? ` advTm="${Math.round(wait * 1000)}"` : '', plain = (inner) => `<p:transition spd="med"${adv}>${inner}</p:transition>`;
    if (trans === 'move') return `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">${plain('<p159:morph option="byObject"/>')}</mc:Choice><mc:Fallback>${plain('<p:fade/>')}</mc:Fallback></mc:AlternateContent>`;
    return plain(trans === 'push' ? '<p:push dir="l"/>' : trans ? '<p:fade/>' : '');
  }
  const SUB = { top: 1, right: 2, bottom: 4, left: 8 };
  /** The steps of a slide, each click as PowerPoint writes it. */
  function timing(slide, { names, groups, w }) {
    // PowerPoint moves a group as one, so the steps of what is in it become one step of the group.
    const all = X.clicks(slide).map((l) => { const met = new Map(), out = l.filter((p) => { const g = groups.get(p.step.a.on); if (!g) return true; const k = `${g.id} ${p.step.a.how} ${p.step.a.out || 0}`; met.set(k, (met.get(k) || 0) + 1); return met.get(k) === 1; }); for (const [k, n] of met) if (n < [...groups.values()].find((g) => g.id === +k.split(' ')[0]).size) w.miss('Steps of single things in a group, which are steps of the whole group there'); return out; });
    if (!all.some((c) => c.length)) return '';
    let id = 3;
    const builds = new Map(), effect = (p, kind) => {
      const { how = 'appear', from = 'bottom', out } = p.step.a, g = groups.get(p.step.a.on), sp = g?.id ?? names.get(p.step.a.on), o = g ? { kind: 'group' } : slide.objects.find((q) => q.id === p.step.a.on), rows = p.para && !g ? p.para.map((k) => o.text.findIndex((q) => q.id === k)) : null;
      const to = `<p:tgtEl><p:spTgt spid="${sp}">${rows ? `<p:txEl><p:pRg st="${Math.min(...rows)}" end="${Math.max(...rows)}"/></p:txEl>` : ''}</p:spTgt></p:tgtEl>`, long = how === 'fade' ? 300 : how === 'move' ? 400 : 0;
      if (o.kind === 'text' || o.kind === 'shape') builds.set(sp, !!rows);
      const show = `<p:set><p:cBhvr><p:cTn id="${id + 1}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${out && long ? long - 1 : 0}"/></p:stCondLst></p:cTn>${to}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${out ? 'hidden' : 'visible'}"/></p:to></p:set>`;
      const fade = `<p:animEffect transition="${out ? 'out' : 'in'}" filter="fade"><p:cBhvr><p:cTn id="${id + 2}" dur="${long}"/>${to}</p:cBhvr></p:animEffect>`;
      const far = { left: ['ppt_x', '0-#ppt_w/2'], right: ['ppt_x', '1+#ppt_w/2'], top: ['ppt_y', '0-#ppt_h/2'], bottom: ['ppt_y', '1+#ppt_h/2'] }[from], move = ['ppt_x', 'ppt_y'].map((axis, i) => { const away = axis === far[0] ? far[1] : `#${axis}`, l = out ? [`${axis}`, away.replace(/#/g, '')] : [away, `#${axis}`]; return `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${id + 2 + i}" dur="${long}" fill="hold"/>${to}<p:attrNameLst><p:attrName>${axis}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${l[0]}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${l[1]}"/></p:val></p:tav></p:tavLst></p:anim>`; }).join('');
      const inner = how === 'fade' ? (out ? fade + show : show + fade) : how === 'move' ? (out ? move + show : show + move) : show;
      const x = `<p:par><p:cTn id="${id}" presetID="${{ appear: 1, fade: 10, move: 2 }[how]}" presetClass="${out ? 'exit' : 'entr'}" presetSubtype="${how === 'move' ? SUB[from] : 0}" fill="hold" ${rows || o.kind === 'text' || o.kind === 'shape' ? 'grpId="0" ' : ''}nodeType="${kind}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`;
      id += 4;
      return { x, long };
    };
    const clicks = all.map((parts, n) => {
      if (!parts.length) return '';
      const outer = id++, groups = [[]];
      for (const p of parts) { if (p.after && groups[groups.length - 1].length) groups.push([]); groups[groups.length - 1].push(p); }
      let at = 0, first = true;
      const inner = groups.map((g) => { const gid = id++, l = g.map((p) => { const kind = first && n > 0 ? 'clickEffect' : p.after ? 'afterEffect' : 'withEffect'; first = false; return effect(p, kind); }), x = `<p:par><p:cTn id="${gid}" fill="hold"><p:stCondLst><p:cond delay="${at}"/></p:stCondLst><p:childTnLst>${l.map((q) => q.x).join('')}</p:childTnLst></p:cTn></p:par>`; at += Math.max(...l.map((q) => q.long)); return x; }).join('');
      return `<p:par><p:cTn id="${outer}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>${n ? '' : '<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>'}</p:stCondLst><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`;
    }).join('');
    return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clicks}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>${builds.size ? `<p:bldLst>${[...builds].map(([sp, by]) => `<p:bldP spid="${sp}" grpId="0"${by ? ' build="p"' : ''} animBg="0"/>`).join('').replace(/ animBg="0"/g, '')}</p:bldLst>` : ''}</p:timing>`;
  }

  // ---- the whole file --------------------------------------------------------------------------------------------------------------

  class Writer {
    constructor(deck, name) { const t = T.themeOf(deck); Object.assign(this, { deck, title: name, parts: [], files: [], media_: new Map(), missed: new Map(), types: new Map(), head: deck.theme.head || t.head, body: deck.theme.body || t.body }); }
    miss(k) { this.missed.set(k, (this.missed.get(k) || 0) + 1); }
    /** How much smaller the letters are so that the text fits. Only a browser can measure that. */
    scale(slide, o) {
      if (typeof document === 'undefined' || !S.draw) return 1;
      this.room ??= (() => { const r = document.createElement('div'); r.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden'; document.body.append(r); return r; })();
      const x = document.createElement('div');
      x.className = 'sl-o';
      this.room.replaceChildren(x);
      S.draw.drawObject(x, this.deck, slide, o, S.draw.context(this.deck, { url: () => '' }));
      S.draw.fit(x);
      return x.querySelector('.sl-w')?.k ?? 1;
    }
    media(id) {
      if (!this.media_.has(id)) this.media_.set(id, (async () => {
        const p = this.deck.pics.get(id);
        if (!p) { this.miss('Pictures that are missing'); return null; }
        let { type, bytes } = p;
        if (!['image/png', 'image/jpeg', 'image/gif', 'image/bmp'].includes(type)) { // PowerPoint doesn't know the newer kinds
          if (typeof createImageBitmap === 'undefined') { this.miss('Pictures of a kind that PowerPoint doesn’t know'); return null; }
          try { const m = await createImageBitmap(new Blob([bytes], { type })), c = document.createElement('canvas'); c.width = m.width; c.height = m.height; c.getContext('2d').drawImage(m, 0, 0); bytes = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer()); type = 'image/png'; } catch { this.miss('Pictures of a kind that PowerPoint doesn’t know'); return null; }
        }
        const end = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp' }[type], path = `image${this.pictures = (this.pictures || 0) + 1}.${end}`;
        this.types.set(end, type);
        this.files.push({ name: `ppt/media/${path}`, data: bytes });
        return path;
      })());
      return this.media_.get(id);
    }
    put(part, xml, type) { this.files.push({ name: part.path, data: HEAD + xml }); if (type) this.parts.push([part.path, type]); if (part.rels.length) { const i = part.path.lastIndexOf('/'); this.files.push({ name: `${part.path.slice(0, i + 1)}_rels/${part.path.slice(i + 1)}.rels`, data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${part.rels.map((r) => `<Relationship Id="${r.id}" Type="${REL}${r.type}" Target="${esc(r.target)}"${r.outside ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>` }); } }
    theme(path) {
      const c = (k) => T.colour(this.deck, k).slice(1).toUpperCase(), one = (n, k) => `<a:${n}><a:srgbClr val="${c(k)}"/></a:${n}>`, solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', ln = (w) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${solid}<a:prstDash val="solid"/></a:ln>`, no = '<a:effectStyle><a:effectLst/></a:effectStyle>', f = (n, v) => `<a:${n}><a:latin typeface="${font(v)}"/><a:ea typeface=""/><a:cs typeface=""/></a:${n}>`;
      this.put(new Part(this, path), `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${esc(T.themeOf(this.deck).title)}"><a:themeElements><a:clrScheme name="${esc(T.themeOf(this.deck).title)}">${one('dk1', 'ink')}${one('lt1', 'bg')}${one('dk2', 'dim')}${one('lt2', 'soft')}${[1, 2, 3, 4, 5, 6].map((i) => one('accent' + i, 'a' + i)).join('')}${one('hlink', 'ink')}${one('folHlink', 'ink')}</a:clrScheme><a:fontScheme name="${esc(T.themeOf(this.deck).title)}">${f('majorFont', this.head)}${f('minorFont', this.body)}</a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst><a:effectStyleLst>${no.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`, 'application/vnd.openxmlformats-officedocument.theme+xml');
    }
    async run() {
      const { deck } = this, [W, H] = deck.size, layouts = T.layoutsOf(deck).map(([id]) => id), index = (id) => { const l = T.layoutOf(deck, id).id, i = layouts.indexOf(l); return i < 0 ? layouts.push(l) : i + 1; };
      const at = deck.slides.map((s) => index(s.layout)), noted = deck.slides.map((s) => F.plain(s.notes).trim() !== ''), any = noted.some(Boolean), clr = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
      this.theme('ppt/theme/theme1.xml');
      // The layouts, each with its own art and its places for text
      for (let i = 0; i < layouts.length; i++) {
        const l = T.layoutOf(deck, layouts[i]), part = new Part(this, `ppt/slideLayouts/slideLayout${i + 1}.xml`), fake = { id: 'x', layout: layouts[i], a: {}, objects: l.objects };
        part.rel('slideMaster', '../slideMasters/slideMaster1.xml');
        let inner = await part.tree(l.objects, fake);
        for (const [role, r] of Object.entries(l.roles)) {
          if (!PH[role]) continue;
          const o = F.object({ id: 'ph-' + role, kind: 'text', a: { role } }), s = T.styleOf(deck, fake, o), id = part.ids++, name = { number: 'Slide number', footer: 'Footer', date: 'Date' }[role] || T.PROMPTS[role] || role, ph = role === 'title' && l.a.kind === 'title' ? 'type="ctrTitle"' : PH[role];
          inner += `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)} ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${part.xfrm(r.box || T.boxOf(deck, fake, o))}</p:spPr><p:txBody>${part.bodyPr({ ...s, fit: role === 'number' || role === 'footer' ? 'none' : s.fit }, 1)}<a:lstStyle>${part.levels({ ...s, list: r.list })}</a:lstStyle><a:p>${role === 'number' ? '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US"/><a:t>‹#›</a:t></a:fld>' : role === 'footer' ? (deck.footer ? `<a:r><a:rPr lang="en-US"/><a:t>${esc(deck.footer)}</a:t></a:r>` : '<a:endParaRPr lang="en-US"/>') : `<a:r><a:rPr lang="en-US"/><a:t>${esc(name)}</a:t></a:r>`}</a:p></p:txBody></p:sp>`;
        }
        const type = { title: 'title', section: 'secHead', content: 'obj', two: 'twoObj', picture: 'picTx', blank: 'blank' }[l.a.kind];
        this.put(part, `<p:sldLayout ${NS} type="${type}" preserve="1"><p:cSld name="${esc(l.a.name || T.LAYOUTS.find(([k]) => k === l.a.kind)?.[1] || 'Layout')}">${await part.ground(l.a.fill)}${part.sheet(inner)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, TYPE + 'slideLayout+xml');
      }
      const master = new Part(this, 'ppt/slideMasters/slideMaster1.xml'), usual = { size: 18, weight: 400, ink: 'ink', dot: 'ink', align: 'left', across: 'top', line: 1.3, track: 0, above: 0, below: 6, pad: [0, 0, 0, 0], fit: 'shrink', face: this.body }, name = { ...usual, size: 34, face: this.head }, hold = (id, n, ph, box, s) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${n}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${master.xfrm(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody>${master.bodyPr(s, 1)}<a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${n}</a:t></a:r></a:p></p:txBody></p:sp>`;
      layouts.forEach((_, i) => master.rel('slideLayout', `../slideLayouts/slideLayout${i + 1}.xml`)); const themed = master.rel('theme', '../theme/theme1.xml'); void themed;
      const small = (id, n, ph, x, w, al, inner) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${n}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${master.xfrm([W * x, H * 0.93, W * w, H * 0.035])}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody>${master.bodyPr({ ...usual, across: 'middle', fit: 'none' }, 1)}<a:lstStyle><a:lvl1pPr algn="${al}"><a:defRPr sz="1100"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle><a:p>${inner}</a:p></p:txBody></p:sp>`;
      this.put(master, `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${master.sheet(hold(2, 'Title', 'type="title"', [W * 0.067, H * 0.09, W * 0.866, H * 0.09], name) + hold(3, 'Text', 'type="body" idx="1"', [W * 0.067, H * 0.24, W * 0.866, H * 0.64], usual) + small(4, 'Date', 'type="dt" sz="half" idx="2"', 0.4, 0.2, 'l', '<a:endParaRPr lang="en-US"/>') + small(5, 'Footer', 'type="ftr" sz="quarter" idx="3"', 0.067, 0.3, 'l', '<a:endParaRPr lang="en-US"/>') + small(6, 'Slide number', 'type="sldNum" sz="quarter" idx="4"', 0.87, 0.063, 'r', '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US"/><a:t>‹#›</a:t></a:fld>'))}</p:cSld>${clr}<p:sldLayoutIdLst>${layouts.map((_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldLayoutIdLst><p:txStyles><p:titleStyle>${master.levels(name)}</p:titleStyle><p:bodyStyle>${master.levels({ ...usual, list: 'bullet' })}</p:bodyStyle><p:otherStyle>${master.levels({ ...usual, below: 0 })}</p:otherStyle></p:txStyles></p:sldMaster>`, TYPE + 'slideMaster+xml');
      // The slides
      for (let i = 0; i < deck.slides.length; i++) {
        const s = deck.slides[i], part = new Part(this, `ppt/slides/slide${i + 1}.xml`), l = T.layoutOf(deck, s);
        part.rel('slideLayout', `../slideLayouts/slideLayout${at[i]}.xml`);
        let inner = await part.tree(s.objects, s);
        const foot = (role, text) => { const id = part.ids++; return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${role === 'number' ? 'Slide number' : 'Footer'} ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${PH[role]}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${text}</a:p></p:txBody></p:sp>`; };
        if (!s.a.bare) { if (deck.numbers && l.roles.number) inner += foot('number', `<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US"/><a:t>${i + 1}</a:t></a:fld>`); if (deck.footer && l.roles.footer) inner += foot('footer', `<a:r><a:rPr lang="en-US"/><a:t>${esc(deck.footer)}</a:t></a:r>`); }
        if (noted[i]) part.rel('notesSlide', `../notesSlides/notesSlide${i + 1}.xml`);
        const back = await part.ground(s.a.fill, s.a.back);
        this.put(part, `<p:sld ${NS}${s.a.skip ? ' show="0"' : ''}><p:cSld>${back}${part.sheet(inner)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transition(s.a)}${timing(s, part)}</p:sld>`, TYPE + 'slide+xml');
        if (noted[i]) {
          const n = new Part(this, `ppt/notesSlides/notesSlide${i + 1}.xml`);
          n.rel('notesMaster', '../notesMasters/notesMaster1.xml'); n.rel('slide', `../slides/slide${i + 1}.xml`);
          this.put(n, `<p:notes ${NS}><p:cSld>${n.sheet(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${n.paras(s.notes, { ...usual, size: 12, line: 1.2, below: 0 }, true)}</p:txBody></p:sp>`)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`, TYPE + 'notesSlide+xml');
        }
      }
      if (any) {
        this.theme('ppt/theme/theme2.xml');
        const n = new Part(this, 'ppt/notesMasters/notesMaster1.xml');
        n.rel('theme', '../theme/theme2.xml');
        const place = (id, name, ph, box, body) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"${body ? '' : ' noRot="1" noChangeAspect="1"'}/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${n.xfrm(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>${body ? '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Notes</a:t></a:r></a:p></p:txBody>' : ''}</p:sp>`, k = Math.min(400 / W, 260 / H);
        this.put(n, `<p:notesMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${n.sheet(place(2, 'Slide', 'type="sldImg" idx="2"', [270 - W * k / 2, 60, W * k, H * k]) + place(3, 'Notes', 'type="body" sz="quarter" idx="3"', [54, 346, 432, 312], true))}</p:cSld>${clr}<p:notesStyle><a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="111111"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`, TYPE + 'notesMaster+xml');
      }
      const top = new Part(this, 'ppt/presentation.xml'), m = top.rel('slideMaster', 'slideMasters/slideMaster1.xml'), ids = deck.slides.map((_, i) => top.rel('slide', `slides/slide${i + 1}.xml`)), nm = any && top.rel('notesMaster', 'notesMasters/notesMaster1.xml');
      top.rel('theme', 'theme/theme1.xml'); top.rel('presProps', 'presProps.xml'); top.rel('tableStyles', 'tableStyles.xml');
      this.put(top, `<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${m}"/></p:sldMasterIdLst>${any ? `<p:notesMasterIdLst><p:notesMasterId r:id="${nm}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${ids.map((r, i) => `<p:sldId id="${256 + i}" r:id="${r}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${e(W)}" cy="${e(H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, TYPE + 'presentation.main+xml');
      this.put(new Part(this, 'ppt/presProps.xml'), `<p:presentationPr ${NS}/>`, TYPE + 'presProps+xml');
      this.put(new Part(this, 'ppt/tableStyles.xml'), '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>', TYPE + 'tableStyles+xml');
      this.files.push({ name: 'docProps/core.xml', data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(this.title || '')}</dc:title></cp:coreProperties>` });
      this.files.push({ name: 'docProps/app.xml', data: `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Allodial Slides</Application></Properties>` });
      this.files.push({ name: '_rels/.rels', data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}extended-properties" Target="docProps/app.xml"/></Relationships>` });
      this.files.unshift({ name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...this.types].map(([k, v]) => `<Default Extension="${k}" ContentType="${v}"/>`).join('')}${this.parts.map(([p, t]) => `<Override PartName="/${p}" ContentType="${t}"/>`).join('')}<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` });
      this.room?.remove();
      const out = await zipper().zip(this.files.map((f) => ({ ...f, modified: new Date(2000, 0, 1) })), { pack: true, type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
      out.missed = [...this.missed].map(([k, n]) => (n > 1 ? `${k} (${n})` : k));
      return out;
    }
  }
  S.exports = { ...S.exports, pptx: async (bytes, name = '') => new Writer(F.read(bytes), name).run() };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
