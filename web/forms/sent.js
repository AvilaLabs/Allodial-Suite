// The page that is sent to somebody. It is one file with the form, base.js, fill.js and this in it, and it can't connect to anything.
'use strict';

Forms.share(function sent(Forms) {
  /** Runs in the page that was sent. */
  Forms.startSent = function startSent() {
    const { fromJson, fillIn, answerFile, prose, newId } = Forms, at = document.getElementById('page'), doc = fromJson(JSON.parse(document.getElementById('form').textContent));
    // Whoever changes something and saves again sends the same answers, only newer. So they count once.
    const id = newId(16), title = doc.form.title || document.title, name = `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Form'}, answers ${id.slice(0, 4)}.${Forms.ANSWER_ENDING}`;
    let safe = true, page = null;
    const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }, button = (cls, text, act) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', () => act(b)); return b; };
    async function finish(values) {
      const text = answerFile(doc, id, Date.now(), values), url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
      const save = () => { const a = el('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); safe = true; };
      save();
      const copied = async (b) => { try { await navigator.clipboard.writeText(text); } catch { area.hidden = false; area.focus(); area.select(); return; } b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy it as text'; }, 2500); };
      const area = el('textarea', 'alf-in'); area.readOnly = true; area.hidden = true; area.rows = 6; area.value = text; area.setAttribute('aria-label', 'Your answers as text');
      return el('div', 'alf-sent', el('p', '', 'Your answers aren’t sent yet. They are in a file that your browser has saved with your other downloads.'), el('p', 'alf-file', name),
        doc.form.back ? prose(doc.form.back, 'alf-about') : el('p', '', 'Send this file to whoever gave you the form, for example as an attachment.'),
        el('p', 'alf-faint', 'The file isn’t encrypted. Whoever gets it can read your answers.'),
        el('div', 'alf-foot', button('solid', 'Save the file again', save), button('quiet', 'Copy it as text', copied), button('quiet', 'Change my answers', () => page.edit())), area);
    }
    at.replaceChildren();
    page = fillIn(at, doc, { title, last: 'Save my answers', finish, onchange: () => { safe = false; } });
    addEventListener('beforeunload', (e) => { if (!safe) e.preventDefault(); });
    Forms.page = page;
  };
  Forms.PAGE_STYLE = `
:root { color-scheme: light dark; --main: light-dark(#ffffff, #171717); --side: light-dark(#f9f9f9, #0d0d0d); --on: light-dark(#ececec, #262626); --ink: light-dark(#0d0d0d, #ececec); --mid: light-dark(#5d5d5d, #b4b4b4); --dim: light-dark(#6e6e6e, #8f8f8f); --line: light-dark(#e2e2e2, #333333); --red: light-dark(#c0271a, #ff8a7d); --accent: light-dark(#6b45a8, #bfa1f0); --hover: light-dark(#f6f6f6, #1f1f1f); }
* { box-sizing: border-box; margin: 0; }
[hidden] { display: none !important; }
html, body { min-height: 100%; background: var(--main); }
body { font: 400 16px/1.5 Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: var(--ink); -webkit-text-size-adjust: 100%; }
button, input, textarea, select { font: inherit; letter-spacing: inherit; color: inherit; }
button { border: 0; background: none; cursor: pointer; }
button:disabled { cursor: default; opacity: .4; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.quiet, .solid { border-radius: 99px; transition: background .12s, color .12s; }
.quiet { color: var(--mid); } .quiet:hover { background: var(--on); color: var(--ink); }
.solid { background: var(--ink); color: var(--main); font-weight: 500; } .solid:hover { background: var(--mid); }
.alf-wait { max-width: 560px; margin: 0 auto; padding: 56px 24px; } .alf-wait p { margin-top: 12px; color: var(--mid); }
.alf-sent p { margin-top: 12px; } .alf-file { font-weight: 500; padding: 12px 16px; border-radius: 13px; background: var(--hover); } .alf-sent .alf-foot { margin-top: 28px; } .alf-sent textarea { margin-top: 16px; font-size: 13px; }
.alf-sent .alf-about { margin-top: 12px; color: var(--ink); }
`;
});
