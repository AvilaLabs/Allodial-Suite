// The text that somebody writes. What gets into the field and out of it goes through a short list, so neither a stranger's text that was
// pasted nor a damaged draft brings anything else along.
'use strict';

Mail.rich = (() => {
  const KEEP = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', s: 's', strike: 's', del: 's', a: 'a', ul: 'ul', ol: 'ol', li: 'li', blockquote: 'blockquote', p: 'div', div: 'div', h1: 'h3', h2: 'h3', h3: 'h3', h4: 'h3', h5: 'h3', h6: 'h3', pre: 'pre', code: 'code', br: 'br', hr: 'hr', img: 'img', section: 'div', article: 'div', header: 'div', footer: 'div', tr: 'div', dt: 'div', dd: 'div' };
  const DROP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'template', 'noscript', 'iframe', 'object', 'svg', 'math', 'textarea', 'select', 'button', 'input']);
  const good = (u) => { u = String(u || '').trim(); return /^(https?:\/\/|mailto:)/i.test(u) && !/[\s<>"]/.test(u) && u.length < 4000 ? u : null; };
  /** The nodes for some HTML. `picture(name)` gives the address of a picture that is in the draft. */
  function into(html, picture = () => null) {
    const doc = new DOMParser().parseFromString(String(html).slice(0, 4e6), 'text/html'), out = document.createDocumentFragment();
    let left = 60000;
    (function walk(from, to, deep) {
      for (const n of from.childNodes) {
        if (left-- < 0) return;
        if (n.nodeType === 3) { to.append(n.data); continue; }
        if (n.nodeType !== 1) continue;
        const t = n.localName;
        if (DROP.has(t)) continue;
        const k = deep < 60 && KEEP[t];
        if (!k) { walk(n, to, deep + 1); if (t === 'td' || t === 'th') to.append(' '); continue; }
        if (k === 'img') { const id = /^cid:([\w.@-]{1,200})$/.exec(n.getAttribute('src') || '')?.[1] ?? n.getAttribute('data-cid'), src = id && picture(id); if (src) to.append(h('img', { src, 'data-cid': id, alt: n.getAttribute('alt') || '' })); continue; }
        const e = document.createElement(k);
        if (k === 'a') { const u = good(n.getAttribute('href')); if (!u) { walk(n, to, deep + 1); continue; } e.setAttribute('href', u); }
        let at = e;
        // Word and Google write bold text as a style.
        const s = n.getAttribute('style') || '', w = /font-weight:\s*(bold|[6-9]00)/i.test(s) && k !== 'b' && k !== 'h3', i = /font-style:\s*italic/i.test(s) && k !== 'i';
        if (w) { at = document.createElement('b'); e.append(at); } if (i) { const x = document.createElement('i'); at.append(x); at = x; }
        if (k !== 'br' && k !== 'hr') walk(n, at, deep + 1);
        to.append(e);
      }
    })(doc.body, out, 0);
    return out;
  }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\u00a0/g, '&nbsp;');
  function html(root) {
    return (function go(e) {
      let s = '';
      for (const n of e.childNodes) {
        if (n.nodeType === 3) { s += esc(n.data); continue; }
        const k = KEEP[n.localName];
        if (n.localName === 'span' && n.style?.fontWeight === 'bold') { s += `<b>${go(n)}</b>`; continue; }
        if (!k) { s += go(n); continue; }
        if (k === 'br' || k === 'hr') s += `<${k}>`;
        else if (k === 'img') { const id = n.getAttribute('data-cid'); if (id) s += `<img src="cid:${esc(id)}" alt="${esc(n.getAttribute('alt') || '')}">`; } else if (k === 'a') { const u = good(n.getAttribute('href')); s += u ? `<a href="${esc(u)}">${go(n)}</a>` : go(n); } else s += `<${k}>${go(n)}</${k}>`;
      }
      return s;
    })(root);
  }
  /** The same as plain text, for programs that only show that. */
  function text(root) {
    const out = [''];
    const add = (s) => { out[out.length - 1] += s; }, line = () => { if (out.at(-1) !== '') out.push(''); };
    (function go(e, list) {
      let n = 0;
      for (const c of e.childNodes) {
        if (c.nodeType === 3) { add(c.data.replace(/\u00a0/g, ' ').replace(/\s*\n\s*/g, e.closest?.('pre') ? '\n' : ' ')); continue; }
        const t = c.localName;
        if (t === 'br') { out.push(''); continue; }
        if (t === 'hr') { line(); add('---'); out.push(''); continue; }
        if (t === 'a') { const u = c.getAttribute('href') || '', w = c.textContent; go(c, list); if (u.replace(/^mailto:/, '') !== w && good(u)) add(` <${u}>`); continue; }
        if (t === 'blockquote') { line(); const at = out.length - 1; go(c, list); line(); for (let i = at; i < out.length - 1; i++) out[i] = `> ${out[i]}`; continue; }
        const block = ['div', 'p', 'ul', 'ol', 'li', 'h3', 'pre'].includes(t);
        if (block) line();
        if (t === 'li') add(e.localName === 'ol' ? `${++n}. ` : '- ');
        go(c, list);
        // An empty line is a block with nothing but a break in it.
        if (block && !(t === 'div' && c.childNodes.length === 1 && c.firstChild.localName === 'br')) line();
      }
    })(root, 0);
    return out.join('\n').replace(/\n{4,}/g, '\n\n\n').trim();
  }
  const plain = (s) => esc(s).split(/\r?\n/).map((l) => `<div>${l || '<br>'}</div>`).join('');
  return { into, html, text, plain, esc, good };
})();
