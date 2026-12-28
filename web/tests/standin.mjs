// node standin.mjs PORT WHO    answers like the Allodial Key app of somebody, for the test of the desktop app
import { createServer } from 'node:http';
import { answer } from './keyapp.mjs';
const [port, who] = process.argv.slice(2), given = [];
createServer((q, r) => {
  const url = new URL(q.url, `http://127.0.0.1:${port}`);
  if (!url.searchParams.get('to')) return r.writeHead(404).end();
  r.writeHead(200, { 'Content-Type': 'text/html' }).end(`<meta http-equiv="refresh" content="0;url=${answer(who, url.href, 0, [], given)}">`);
}).listen(+port, '127.0.0.1');
