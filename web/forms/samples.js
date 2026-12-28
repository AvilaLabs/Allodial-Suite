// Forms to start from, and a made-up one with answers for the page of its own.
'use strict';

(() => {
const { make, newId, derive, listed } = Forms, E = Forms.edit;

/** A form from a short list. A question is [kind, title, more], where options, rows and columns are lists of texts. */
function build(form, list, name = null) {
  const doc = make(name ? derive(name) : newId()), marks = {};
  let n = 0;
  const id = (...l) => (name ? derive(name, ...l) : newId());
  for (const [i, [, , more = {}]] of list.entries()) if (more.mark) marks[more.mark] = id(i);
  const to = (m) => (m === 'end' ? 'end' : marks[m]);
  doc.form = { ...form, ...(form.next && { next: to(form.next) }) };
  let at = '';
  for (const [i, [kind, title, { mark, next, right, ...more } = {}]] of list.entries()) {
    const o = { ...more, kind, title, order: (at = E.between(at, null)) }, k = mark ? marks[mark] : id(i);
    for (const what of ['options', 'rows', 'cols']) if (o[what]) { let p = ''; o[what] = Object.fromEntries(o[what].map((x) => { const [text, go] = Array.isArray(x) ? x : [x], key = id(i, what, n++); return [key, { order: (p = E.between(p, null)), text, ...(go && { go: to(go) }) }]; })); }
    if (next) o.next = to(next);
    if (right) o.right = o.options ? listed(o.options).filter(([, x]) => right.includes(x.text)).map(([x]) => x) : right;
    doc.items[k] = o;
  }
  return doc;
}

const TEMPLATES = [
  { name: 'Contact details', about: 'Names, addresses and how to reach people', make: () => build({ title: 'Contact details', about: 'So that we can reach you. Leave out what you don’t want to say.' }, [
    ['short', 'Name', { need: 1 }], ['email', 'Email address'], ['short', 'Phone number', { check: { how: 'phone' } }], ['long', 'Address'], ['dropdown', 'How do you like to be reached?', { options: ['By email', 'By phone', 'By letter'] }], ['long', 'Is there anything else we should know?']]) },
  { name: 'Event', about: 'Who comes, with how many, and what they eat', make: () => build({ title: 'Invitation', about: 'Say what it is, when it begins and where.', thanks: 'We look forward to it.' }, [
    ['short', 'Your name', { need: 1 }], ['choice', 'Are you coming?', { need: 1, options: ['Yes', ['No', 'end']] }], ['section', 'About your visit'], ['number', 'How many of you are coming?', { need: 1, whole: 1, check: { how: 'range', min: 1, max: 20 } }],
    ['choices', 'What do you eat?', { options: ['Everything', 'Vegetarian', 'Vegan', 'No gluten', 'No nuts'], other: 1 }], ['time', 'When will you arrive?'], ['long', 'Is there anything you need?']]) },
  { name: 'Feedback', about: 'What was good and what could be better', make: () => build({ title: 'How was it?', about: 'It takes about two minutes. You don’t have to say who you are.', thanks: 'We read every answer.' }, [
    ['rating', 'How was it overall?', { need: 1, stars: 5 }], ['grid', 'How were the parts?', { rows: ['Place', 'Time', 'Content'], cols: ['Bad', 'Fair', 'Good', 'Very good'] }], ['scale', 'Would you come again?', { from: 0, to: 10, low: 'Certainly not', high: 'Certainly' }],
    ['long', 'What was good?'], ['long', 'What could be better?']]) },
  { name: 'Order', about: 'What people want, how many, and when', make: () => build({ title: 'Order', about: 'Say what can be ordered, what it costs, and until when.', thanks: 'We have your order.' }, [
    ['short', 'Your name', { need: 1 }], ['email', 'Email address', { need: 1 }], ['dropdown', 'What would you like?', { need: 1, options: ['First product', 'Second product', 'Third product'] }], ['number', 'How many?', { need: 1, whole: 1, check: { how: 'range', min: 1, max: 100 } }],
    ['choice', 'How do you get it?', { need: 1, options: [['I pick it up', 'end'], 'Please deliver it'] }], ['section', 'Delivery'], ['long', 'Address', { need: 1 }], ['date', 'On which day?']]) },
];

/** A made-up form with answers. It is the same each time. */
function sample() {
  const doc = build({ title: 'Garden day in spring', about: 'We plant the beds on Saturday, 17 April, from ten in the morning. Tell us whether you can help and what you eat.\nEverything on this page is made up.', thanks: 'Bring gloves if you have some.', back: 'Send the file to garden@example.org, please.' }, [
    ['short', 'Your name', { need: 1 }], ['choice', 'Can you come?', { need: 1, options: ['Yes, all day', 'Only for some hours', ['No, not this time', 'last']] }], ['section', 'The day', { about: 'This is for those who come.' }], ['choices', 'What would you like to do?', { options: ['Dig', 'Plant', 'Build the fence', 'Cook'], other: 1 }],
    ['number', 'How many of you are coming?', { need: 1, whole: 1, check: { how: 'range', min: 1, max: 12 } }], ['grid', 'What do you eat?', { rows: ['Soup', 'Bread', 'Cake'], cols: ['A lot', 'A little', 'None'] }], ['time', 'When will you arrive?'], ['section', 'Before you go', { mark: 'last' }], ['rating', 'How did you like the last garden day?', { stars: 5 }], ['long', 'Is there anything you want to tell us?']], 'garden');
  const ids = listed(doc.items).filter(([, o]) => Forms.asks(o)).map(([k]) => k), pick = (i, ...l) => { const o = listed(doc.items[ids[i]].options).map(([k]) => k); return l.map((x) => (typeof x === 'number' ? o[x] : { other: x })); };
  const [rows, cols] = ['rows', 'cols'].map((w) => listed(doc.items[ids[4]][w]).map(([k]) => k)), eats = (...l) => Object.fromEntries(l.map((c, i) => [rows[i], [cols[c]]]));
  const people = [['Mara', 0, [0, 1], 2, [0, 1, 0], '10:00', 5, 'The apple tree by the gate needs a stake.'], ['Jonas', 0, [2], 1, [1, 0, 1], '10:00', 4, ''], ['Emil', 1, [1, 3], 4, [0, 0, 0], '11:30', 5, 'We bring two cakes.'], ['Ada', 2, null, 0, null, '', 3, 'I am away that week. Next time.'], ['Noor', 0, [1, 'Look after the children'], 3, [0, 1, 2], '10:15', 4, ''], ['Ivo', 1, [0], 1, [1, 1, 0], '13:00', 2, 'Last time there were too few spades.'], ['Lena', 0, [1, 3], 2, [0, 0, 0], '09:45', 5, ''], ['Paul', 2, null, 0, null, '', 0, '']];
  people.forEach(([name, come, does, n, eat, time, stars, says], i) => { const v = { [ids[0]]: name, [ids[1]]: pick(1, come), ...(does && { [ids[2]]: pick(2, ...does), [ids[3]]: n, [ids[4]]: eats(...eat), [ids[5]]: time }), ...(stars && { [ids[6]]: stars }), ...(says && { [ids[7]]: says }) }; doc.answers[derive('garden', name)] = { at: Date.UTC(2027, 2, 20 + i, 8 + i, 7 * i), in: v }; });
  return doc;
}
const starts = TEMPLATES.map((t) => ({ name: t.name, what: t.about, make: () => Forms.write(t.make()) }));
Object.assign(Forms, { TEMPLATES, starts, sample, build });
})();
