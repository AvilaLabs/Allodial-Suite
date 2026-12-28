// Files of older and newer programs. What needs nothing new is written as version 1, so that a program from before can open it, and one
// that is newer than the program is refused and not written over with less in it. node web/sheets/tests/newer.mjs
import { S, text } from './random.mjs';
let bad = 0;
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + String(more).slice(0, 400)}`); };
const enc = new TextEncoder(), throws = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
// Written by the program before there were rules, tables and comments.
const OLD = `{"allodial":"sheets","version":1,
"styles":{
"4r3FqwQ":{"italic":true,"align":"right"},
"KDNFPJV":{"bold":true}
},
"names":{"rate":["Rate","=[1!$1,$1]"]},
"sheets":{
"1":{"name":"Sales",
"order":"V",
"frozen":[1,0],
"rows":{"new":["4+8k3Tq1"],"gone":"7 9-12","size":{"0":38}},
"merged":{"0,0":"3,0"},
"filter":{"columns":{"0":{"hide":["x"]}},"range":"=[0,1:2,20]"},
"charts":{"c1":{"at":{"h":200,"w":300,"x":1,"y":2},"range":"=[0,1:2,20]","title":"One","type":"line"}},
"cells":{
"0":{"0":["Month","KDNFPJV"]},
"4":{"0":"x","1":4120},
"4+8k3Tq1":{"1":["=SUM([0,.:.,4])","4r3FqwQ","a note",["other"]]}
}}
}}
`;
const open = (t) => { const b = S.Book.open(enc.encode(t)); b.run(); return b; }, fresh = open(OLD).save();
const ids = (t) => t.replace(/"styles":\{\n[^]*?\n\},\n/, '').replace(/"(\w{7})"(?=[\],])/g, '"s"');
check('an old file opens and is written as it was', ids(fresh) === ids(OLD), fresh);
check('as version 1', /"version":1,/.test(fresh));
const b = open(OLD), run = (what, id, v) => b.apply([{ t: 'prop', s: '1', what, id, v }]);
const back = run('thing', ['rules', 'r1'], { on: ['=[1,1:1,20]'], type: 'cell', test: '>', a: '5', look: { bold: true } });
check('with a rule it is version 2', /"version":2,/.test(b.save()));
b.apply(back); check('and version 1 again without', b.save() === fresh);
for (const [what, ...step] of [['a comment', 'thing', ['talks', 't1'], { cell: '1,4', by: 'Ana', when: '2026-12-28T10:00', text: 'Is this right?' }], ['a group', 'level', 4, 1]]) { const undo = run(...step), t = b.save(); check(`${what} is version 2, and is read again`, /"version":2,/.test(t) && open(t).save() === t); b.apply(undo); }
b.apply([{ t: 'cell', s: '1', r: 4, c: 1, e: [4120, S.styleId({ rotate: 45 })] }]); check('turned text is version 2', /"version":2,/.test(b.save()));
const later = OLD.replace('"version":1', '"version":3').replace('"cells":{', '"holograms":{"h1":{}},\n"cells":{');
check('a file of a newer program is refused', /newer version/.test(throws(() => open(later))));
check('and is not merged either, so both versions stay', /newer version/.test(throws(() => S.merge(enc.encode(OLD), enc.encode(OLD.replace('4120', '1')), enc.encode(later)))));
const two = b.save(), one = OLD.replace('4120', '4121');
check('a file from before is merged with one of now', S.readFile(S.merge(enc.encode(OLD), enc.encode(one), enc.encode(two))).sheets.get('1').cells[4][1][0] === 4121);
for (const [what, t] of [['a rule without cells', '"rules":{"r1":{"type":"cell"}}'], ['a rule that is a list', '"rules":[1]'], ['a comment on no cell', '"talks":{"t1":{"cell":"x","text":"a"}}'], ['a level of 90', '"rows":{"level":{"1":90}}']]) check(`${what} is damage`, /damaged/.test(throws(() => open(`{"allodial":"sheets","version":2,"sheets":{"1":{"name":"A","order":"V",${t},"cells":{}}}}`))));
console.log(`== newer: ${bad} bad`);
process.exit(bad ? 1 : 0);
