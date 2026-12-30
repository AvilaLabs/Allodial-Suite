// The address that the page has in the app for phones, for a test in a browser. It answers as Web.java does, so `phone/send.js` runs here as it
// is: what is sent comes in a header, and how it went is the first byte of the answer. Behind it is a Drive for the desktop.
import { createServer, request } from 'node:http';
import { readFileSync } from 'node:fs';
import { R } from './live.mjs';

const STATUS = JSON.parse(/STATUS = (\[[\d, ]+\])/.exec(readFileSync(R + '/web/phone/send.js', 'utf8'))[1]);

/** `port` is the one of Drive, and `heard` gets the path of everything that is sent. */
export async function appDoor(port, heard = () => {}) {
  const there = `127.0.0.1:${port}`, only = { host: there, origin: `http://${there}` };
  const door = createServer({ maxHeaderSize: 1 << 26 }, (q, r) => {
    if (q.method === 'GET') {
      if (q.url === '/lock') return r.end(Buffer.alloc(32, 7));
      const to = request({ host: '127.0.0.1', port, path: q.url, headers: { ...q.headers, host: there, ...(q.headers.origin && { origin: `http://${there}` }) } }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
      to.on('error', () => r.destroy());
      r.on('close', () => to.destroy());
      return to.end();
    }
    heard(q.url);
    q.resume(); // Android doesn't show it to the app
    const waits = 'x-waits' in q.headers, no = () => (waits ? r.writeHead(404).end() : r.end(Buffer.of(STATUS.indexOf(404))));
    if (q.method !== 'POST' || !['/', '/server', '/mail'].includes(q.url)) return no();
    const to = request({ host: '127.0.0.1', port, path: q.url, method: 'POST', headers: only }, (a) => {
      const l = [];
      a.on('data', (d) => l.push(d)).on('end', () => {
        if (waits) return r.writeHead(a.statusCode, { 'content-type': 'application/octet-stream' }).end(Buffer.concat(l));
        const how = STATUS.indexOf(a.statusCode);
        r.end(Buffer.concat([Buffer.of(how < 0 ? STATUS.indexOf(500) : how), ...l]));
      });
    });
    to.on('error', () => r.destroy());
    r.on('close', () => to.destroy());
    to.end(Buffer.from(q.headers['x-body'] || '', 'base64'));
  });
  await new Promise((ok) => door.listen(0, '127.0.0.1', ok));
  return door;
}
