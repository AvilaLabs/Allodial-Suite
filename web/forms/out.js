// Makes the page that can be sent to somebody.
'use strict';

(() => {
const { read, toSend, pack } = Forms;

const escaped = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The name of a script or a style by its content. The page only runs the one that has this name, so nothing can be put into it. */
async function hash(text) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))); return `'sha256-${btoa(String.fromCharCode(...h))}'`; }

/** The form as one page of HTML. Nothing in it comes from somewhere else, and its rules forbid it to connect to anything. */
async function page(doc, name = '') {
  // JSON between tags can't end them, as it has no < in it.
  const form = pack(toSend(doc)).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const script = `'use strict';\nvar Forms = { shared: [] };\n${Forms.shared.map((f) => `(${f})(Forms);`).join('\n')}\nForms.startSent();\n`.replace(/\r\n?/g, '\n'), style = `${Forms.PAGE_STYLE}${Forms.STYLE}`.replace(/\r\n?/g, '\n');
  if (/<\/script|<!--/i.test(script) || /<\/style/i.test(style)) throw new Error('This page can’t be made.');
  const rules = `default-src 'none'; script-src ${await hash(script)}; style-src ${await hash(style)}; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'`, title = escaped(doc.form.title || name || 'Form');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${rules}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="x-dns-prefetch-control" content="off">
<title>${title}</title>
<!-- Made with Allodial Forms, which is free software under the AGPL, version 3 or later. Its source is the script below. -->
<style>${style}</style>
</head>
<body>
<div id="page"><div class="alf-wait"><h1>${title}</h1><p>If the questions don’t show, this file is open in a preview. Save it on a computer, and open it there in a browser such as Firefox, Chrome or Safari. iPhones usually show only a preview.</p></div></div>
<script type="application/json" id="form">${form}</script>
<script>${script}</script>
</body>
</html>
`;
}
Forms.exports.html = async (bytes, name) => new Blob([await page(read(bytes), name)], { type: 'text/html;charset=utf-8' });
Forms.pageToSend = page;
})();
