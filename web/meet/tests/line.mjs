// Meetings between made-up people, with the real engine and the real server, and without a browser.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const R = fileURLToPath(new URL('../../..', import.meta.url)), Meet = createRequire(import.meta.url)('../line.js');
const wasm = readFileSync(R + 'web/meet/engine.wasm'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, port = +(process.env.PORT || 7690);
const check = (what, is, more) => { if (!is) bad++; console.log(`${is ? 'ok  ' : 'BAD '} ${what}${is ? '' : ` ${JSON.stringify(more)}`}`); };
const until = async (what, f) => { for (let i = 0; i < 160; i++) { if (f()) return check(what, true); await sleep(50); } check(what, false, 'it never came'); };
const hex = (b) => Buffer.from(b).toString('hex');

async function meeting(free, f) {
  const { secp } = await import('./lead.mjs'), lead = secp.secret(), link = Uint8Array.from([free ? 1 : 0, ...secp.point(lead)]);
  const at = port++, first = (await Meet.engine(wasm))(0, link, lead), all = [];
  const word = first.slice(48), p = spawn((process.env.CARGO_TARGET_DIR || R + 'target') + '/debug/examples/meet', [at, free ? 'free' : 'shut', hex(first.slice(32, 48)), createHash('sha256').update(word).digest('hex')], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => p.stdout.once('data', r));
  const come = async (name, leads, more = {}) => {
    const x = { frames: [], sends: [], chats: [], kept: 0 };
    x.line = new Meet.Line({ ask: await Meet.engine(wasm), url: `ws://127.0.0.1:${at}/meet/line`, link, lead: leads ? lead : null, name, kept: (n) => (x.kept = n), ...more,
      on: { changed() {}, frame: (...a) => x.frames.push(a), send: (...a) => x.sends.push(a), chat: (...a) => x.chats.push(a), over: (why) => (x.why = why) } });
    all.push(x);
    x.names = () => [...x.line.people.values()].map((p) => p.name).sort().join();
    x.hears = (words) => x.frames.some((f) => Buffer.from(f[3]).toString() === words);
    x.says = (words) => x.line.send(0, 0, Buffer.from(words));
    return x;
  };
  try { await f({ come, lead, link }); } finally { for (const x of all) x.line.end('left'); p.kill(); await sleep(50); }
}

console.log('== one lets the others in');
await meeting(false, async ({ come }) => {
  const ann = await come('Ann', true), ben = await come('Ben'), cat = await come('Cat');
  await until('both knock', () => ann.line.waiting.size === 2);
  check('with their names', [...ann.line.waiting.values()].map((w) => w.name).sort().join() === 'Ben,Cat');
  check('and nobody else knows', ben.line.people.size === 0 && ben.line.seat == null);
  const of = (name) => [...ann.line.waiting].find((w) => w[1].name === name)[0];
  ann.line.letIn(of('Ben'));
  await until('Ben is in', () => ben.names() === 'Ann' && ann.names() === 'Ben');
  await sleep(1100); ben.says('hello'); ann.says('welcome');
  await until('they hear each other', () => ann.hears('hello') && ben.hears('welcome'));
  check('who waits hears nothing', !cat.frames.length);
  check('two connections for voices, and each comes once', ben.line.voices.every((s) => s?.readyState === 1) && ann.frames.length === 1, ann.frames.length);
  ann.line.letIn(of('Cat'));
  await until('all three', () => [ann, ben, cat].every((x) => x.line.people.size === 2));
  await until('with names', () => cat.names() === 'Ann,Ben' && ben.names() === 'Ann,Cat');
  await sleep(1100); ben.says('now three'); cat.says('me too');
  await until('all hear each other', () => ann.hears('now three') && cat.hears('now three') && ben.hears('me too'));
  check('and nothing from before', !cat.hears('hello'));
  cat.line.set({ hand: true }); cat.line.chat('a question');
  await until('a hand and a chat', () => [...ann.line.people.values()].some((p) => p.name === 'Cat' && p.state.hand) && ben.chats[0]?.[1] === 'a question');
  // the connection of one breaks
  const seat = ben.line.seat; ben.line.socket.close();
  await until('Ben is away', () => ann.line.people.get(seat)?.away);
  await until('and comes back by himself', () => ben.line.open && ann.line.people.get(seat)?.away === false);
  ben.says('back'); ann.says('good');
  await until('and is heard', () => ann.hears('back') && ben.hears('good'));
  // who leads opens the page again
  const kept = ann.kept; ann.line.leave();
  await sleep(300); const ann2 = await come('Ann', true, { least: kept });
  await until('the others are still there', () => ann2.names() === 'Ben,Cat');
  await until('and have the new one', () => [...ben.line.people.values()].filter((p) => p.name === 'Ann' && !p.away).length === 1);
  await sleep(1100); ann2.says('it is me'); ben.says('hi again');
  await until('and hear each other', () => ben.hears('it is me') && cat.hears('it is me') && ann2.hears('hi again'));
  // somebody else leads
  ann2.line.letLead(ben.line.seat);
  await until('Ben can lead', () => ben.line.leads);
  const dan = await come('Dan'); await until('Dan knocks', () => [...ben.line.waiting.values()].some((w) => w.name === 'Dan'));
  ben.line.letIn([...ben.line.waiting.keys()][0]);
  await until('and lets Dan in', () => dan.line.people.size >= 3 && ann2.names().includes('Dan'));
  // somebody is sent away
  await sleep(1100); const n = cat.frames.length; ben.line.sendAway(cat.line.seat);
  await until('Cat is told', () => cat.why === 'removed'); ann2.says('without Cat'); await until('the others go on', () => ben.hears('without Cat') && dan.hears('without Cat'));
  check('and Cat hears nothing', cat.frames.length === n);
  dan.line.leave(); await until('Dan leaves', () => !ann2.names().includes('Dan') && !ben.names().includes('Dan'));
  const big = randomBytes(200000); ben.line.want([[ann2.line.seat, 2]]);
  await until('somebody wants the large picture', () => ann2.sends.some((s) => s[0] === 2 && s[1] === 2)); ann2.line.send(2, 1, big);
  await until('a large one arrives whole', () => ben.frames.some((f) => f[1] === 2 && Buffer.from(f[3]).equals(big)));
});
console.log('== anybody with the link');
await meeting(true, async ({ come, link }) => {
  const all = []; for (const n of ['Ann', 'Ben', 'Cat', 'Dan']) all.push(await come(n));
  await until('all are in', () => all.every((x) => x.line.people.size === 3));
  await until('with names', () => all[0].names() === 'Ben,Cat,Dan' && all[3].names() === 'Ann,Ben,Cat');
  await sleep(1200); all.forEach((x, i) => x.says(`from ${i}`));
  await until('all hear each other', () => all.every((x, i) => all.every((_, j) => i === j || x.hears(`from ${j}`))));
  all[1].line.leave(); await until('one leaves', () => all[0].names() === 'Cat,Dan'); all[0].says('still here'); await until('and the rest goes on', () => all[2].hears('still here'));
  const lead = await come('Eve', true); await until('who leads comes too', () => lead.names() === 'Ann,Cat,Dan'); await sleep(1200);
  lead.line.sendAway(all[2].line.seat); await until('and sends one away', () => all[2].why === 'removed' && all[0].names() === 'Dan,Eve');
  await sleep(100); all[0].says('three left'); await until('they go on', () => lead.hears('three left') && all[3].hears('three left')); check('and that one hears nothing', !all[2].hears('three left'));
  check('the link can be written and read', Meet.readLink(Meet.writeLink(link)).join() === link.join() && Meet.readLink('abc') === null);
});
console.log(`${bad} bad`);
process.exit(bad ? 1 : 0);
