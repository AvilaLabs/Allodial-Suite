// QR codes against the published standard (ISO/IEC 18004), and read back by OpenCV if Python has it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { C, F, tests } from './load.mjs';
const t = tests('qr'), Q = { ...globalThis.Scan.parts, make: globalThis.Scan.make }, hex = (b) => Buffer.from(b).toString('hex'), un = (s) => new Uint8Array(Buffer.from(s.replace(/\s/g, ''), 'hex'));

// The example worked through in the standard: 01234567 in version 1-M
t.same('bytes for correcting errors', hex(Q.correcting(un('10 20 0C 56 61 80 EC 11 EC 11 EC 11 EC 11 EC 11'), 10)), 'a524d4c1ed36c7872c55');
t.same('the level and the mask, 1-M with mask 5 as in the standard', Q.formatBits('M', 5).toString(2).padStart(15, '0'), '100000011001110');
// Table C.1 of the standard, all 32
const FORMAT = '5412 5125 5e7c 5b4b 45f9 40ce 4f97 4aa0 77c4 72f3 7daa 789d 662f 6318 6c41 6976 1689 13be 1ce7 19d0 0762 0255 0d0c 083b 355f 3068 3f31 3a06 24b4 2183 2eda 2bed'.split(' ').map((x) => parseInt(x, 16));
t.same('all levels and masks', ['M', 'L', 'H', 'Q'].flatMap((l) => Array.from({ length: 8 }, (_, m) => Q.formatBits(l, m))), FORMAT);
// Table D.1, versions 7 to 40
const VERSION = '07c94 085bc 09a99 0a4d3 0bbf6 0c762 0d847 0e60d 0f928 10b78 1145d 12a17 13532 149a6 15683 168c9 177ec 18ec4 191e1 1afab 1b08e 1cc1a 1d33f 1ed75 1f250 209d5 216f0 228ba 2379f 24b0b 2542e 26a64 27541 28c69'.split(' ').map((x) => parseInt(x, 16));
t.same('all versions', Array.from({ length: 34 }, (_, i) => Q.versionBits(i + 7)), VERSION);
// Table E.1, where the small squares stand
for (const [v, want] of [[2, [6, 18]], [7, [6, 22, 38]], [14, [6, 26, 46, 66]], [21, [6, 28, 50, 72, 94]], [22, [6, 26, 50, 74, 98]], [32, [6, 34, 60, 86, 112, 138]], [36, [6, 24, 50, 76, 102, 128, 154]], [39, [6, 26, 54, 82, 110, 138, 166]], [40, [6, 30, 58, 86, 114, 142, 170]]]) t.same(`squares of version ${v}`, Q.marks(v), want);
// Table 7, how many bytes fit
const MOST = { L: [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858, 929, 1003, 1091, 1171, 1273, 1367, 1465, 1528, 1628, 1732, 1840, 1952, 2068, 2188, 2303, 2431, 2563, 2699, 2809, 2953], M: [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331], Q: [11, 20, 32, 46, 60, 74, 86, 108, 130, 151, 177, 203, 241, 258, 292, 322, 364, 394, 442, 482, 509, 565, 611, 661, 715, 751, 805, 868, 908, 982, 1030, 1112, 1168, 1228, 1283, 1351, 1423, 1499, 1579, 1663], H: [7, 14, 24, 34, 44, 58, 64, 84, 98, 119, 137, 155, 177, 194, 220, 250, 280, 310, 338, 382, 403, 439, 461, 511, 535, 593, 625, 658, 698, 742, 790, 842, 898, 958, 983, 1051, 1093, 1139, 1219, 1273] };
for (const l in MOST) t.same(`room at level ${l}`, MOST[l].map((_, i) => Q.holds(i + 1, l) - (i < 9 ? 2 : 3)), MOST[l]);
t.check('one byte too many gives nothing', Q.make('x'.repeat(2331)) && Q.make('x'.repeat(2332)) === null);

const list = [];
for (let v = 1; v <= 40; v++) for (const l of ['L', 'M', 'Q', 'H']) if (v < 12 || (v + (l === 'M')) % 5 === 0) { const s = Array.from({ length: MOST[l][v - 1] }, (_, i) => 'BEGIN:VCARD ana@example.org 0123'[(i * 7 + v) % 32]).join(''); list.push([s, Q.make(s, { level: l, version: v })]); }
for (let m = 0; m < 8; m++) list.push([`mask ${m}`, Q.make(`mask ${m}`, { mask: m })]);
const p = F.person({ name: { first: 'Zoë', last: 'Größe-山田' }, tel: [{ label: 'mobile', value: '+49 171 2345678' }, { label: 'work', value: '+49 30 123456' }], mail: [{ label: 'home', value: 'zoe@example.org' }], work: [{ value: { company: 'Käse & Söhne; Ost', title: 'Chefin' } }], addr: [{ label: 'home', value: { street: 'Weg 1', code: '79100', city: 'Freiburg' } }], date: [{ label: 'birthday', value: '--05-03' }], note: 'not in the code' });
const { text: card, less } = C.given.forPhone(p); t.check('a person as a code', !less && !card.includes('not in the code') && card.includes('+49 171'), card); list.push([card, Q.make(card)]);
const long = C.given.forPhone(F.with(p, { web: Array.from({ length: 30 }, (_, i) => ({ label: '', value: `https://example.org/${'x'.repeat(20)}${i}` })), addr: Array.from({ length: 9 }, () => p.addr[0]) })); t.check('a long one is cut down to what a phone can read', long.less && Buffer.byteLength(long.text) <= 600 && long.text.includes('zoe@'), long);

const tmp = existsSync('/dev/shm') ? '/dev/shm/allodial-contacts' : join(tmpdir(), 'allodial-contacts'); mkdirSync(tmp, { recursive: true });
const file = join(tmp, `qr-${process.pid}.json`); writeFileSync(file, JSON.stringify(list));
const PY = `
import json,sys
import numpy as np, cv2
d=cv2.QRCodeDetector(); bad=0; l=json.load(open(sys.argv[1]))
for s,g in l:
    a=np.array(g,dtype=np.uint8); a=np.pad(a,4); img=np.kron(255*(1-a),np.ones((8,8),dtype=np.uint8)).astype(np.uint8)
    t,_=d.detectAndDecodeBytes(img)[:2] if hasattr(d,'detectAndDecodeBytes') else (d.detectAndDecode(img)[0].encode(),0)
    if t!=s.encode():
        # finding it in the picture is not what is tested here
        n=len(g)*8; q=np.array([[[32,32],[32+n,32],[32+n,32+n],[32,32+n]]],dtype=np.float32); t=(d.decodeBytes(img,q)[0] if hasattr(d,'decodeBytes') else d.decode(img,q)[0].encode())
    if t!=s.encode(): bad+=1; print('size',len(g),len(s.encode()),t[:40])
print('READ',len(l)-bad,'of',len(l))`;
const run = spawnSync('python3', ['-c', PY, file], { encoding: 'utf8' }); rmSync(file, { force: true });
if (/No module|not found/.test(run.stderr) || run.error) t.say('OpenCV isn’t here, so nothing was read back'); else { const m = /READ (\d+) of (\d+)/.exec(run.stdout); t.check('all of them are read', m && m[1] === m[2], run.stdout + run.stderr.slice(-600)); t.say(`${m?.[1]} of ${m?.[2]} codes read back by OpenCV`); }
t.end();
