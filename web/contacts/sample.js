// A made-up address book, to try things with. Nobody in it exists.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format;
/** The names have a # between first and last, and what follows is label and value. */
const PEOPLE = `Ana#Ruiz|tel mobile +34 600 123 456|mail home ana.ruiz@example.org|date birthday 1990-01-09|l family choir|star
Bo#Lindqvist|tel mobile +46 70 174 06 05|mail work bo@example.com|job Carpenter @ Lindqvist & Daughters|l craft
Clara#Hoffmann|tel work +49 30 901820|tel mobile +49 171 2345678|mail work c.hoffmann@example.com|job Head of bread @ The Corner Bakery|addr work Hafenstraße 12;24103;Kiel;;Germany|date birthday --03-14|l work|star
Dimitris#Papadopoulos|tel home +30 21 0123 4567|mail home dimitris@example.org|rel spouse Eleni|l neighbours
Eleni#Papadopoulou|tel mobile +30 690 123 4567|date birthday 1984-06-21|l neighbours
Émile#Laurent|mail home emile@example.net|web home page emile.example.net|chat Signal emile.44|l choir
Fatima#Benali|tel mobile +33 6 39 98 12 34|job Doctor @ Clinique du Parc|addr work 14 rue des Lilas;75011;Paris;;France
Farid#Haddad|tel mobile +33 6 39 98 56 78|mail work f.haddad@example.com|l work
Grace#Okafor|tel mobile +44 7700 900123|mail home grace@example.org|date birthday 1978-12-30|l choir|star
Hana#Nováková|tel work +420 601 123 456|mail work hana@example.com|job Notary @ Nováková a syn
Ivo#Marić|tel home +385 1 5550 123|note Knows somebody who repairs accordions.
Jonas#Berg|tel mobile +47 406 12 345|mail home jonas@example.org|own Shoe size 44|l family
Kaia#Berg|tel mobile +47 406 12 399|date birthday 2015-08-02|rel parent Jonas Berg|l family
Liam#O’Connor|mail work liam@example.com|job Photographer|web work oconnor.example.com|l craft
Łucja#Wiśniewska|tel mobile +48 512 345 678|addr home ul. Długa 5;31-147;Kraków;;Poland
Mei#Tanaka|tel work +81 3 1234 5678|job Architect @ Studio Tanaka|mail work mei@example.com
Miguel#Santos|tel mobile +351 912 345 678|date anniversary 2012-01-04|l neighbours
Noor#de Vries|tel mobile +31 6 1234 5678|mail home noor@example.org|l choir work
Oskar#Zimmermann|tel home +49 431 123456|note Rings only after six.
Priya#Raman|tel mobile +91 98765 43210|mail work priya@example.com|job Surveyor @ Raman Associates|l work
Rosa#Marín|tel mobile +34 600 987 654|date birthday 1952-05-01|l family
Sven#Ström|mail home sven@example.org|chat Matrix @sven:example.org
Tom#Whitfield|tel home (217) 555-0100|addr home 1200 W Main St;62701;Springfield;IL;United States|l neighbours
Uma#Fischer|tel mobile +43 660 1234567|mail work uma@example.com|job Teacher|l choir
Vera#Petrova|tel mobile +359 88 123 4567
William#Archer|mail work w.archer@example.com|job Lawyer @ Archer & Cole|tel work +44 20 7946 0123|l work
Yusuf#Demir|tel mobile +90 532 123 45 67|date birthday 1995-11-17
Zoe#Abel|tel mobile +1 415 555 0100|mail home zoe@example.org|l choir
Zoe M.#Abel|tel  415-555-0100|note Sings alto.`;
function sample() {
  const book = F.make(), id = (s) => `sample-${s}`, labels = { family: 'Family', choir: 'Choir', work: 'Work', neighbours: 'Neighbours', craft: 'Craftspeople' };
  for (const [k, name] of Object.entries(labels)) book.labels.set(k, { id: k, name });
  PEOPLE.split('\n').forEach((s, n) => {
    const [name, ...facts] = s.split('|'), [first, last] = name.split('#'), o = { id: id(n), name: { first, last } };
    facts.forEach((f, i) => {
      const [kind, ...rest] = f.split(' '), all = rest.join(' '), put = (label, value) => (o[kind === 'job' ? 'work' : kind] ||= []).push({ id: `${n}-${i}`, label, value });
      if (kind === 'star') o.star = 1; else if (kind === 'l') o.labels = rest; else if (kind === 'note') o.note = all;
      else if (kind === 'job') { const [title, company] = all.split(' @ '); put('', company ? { title, company } : { title }); } else if (kind === 'addr') { const [street, code, city, region, country] = all.slice(5).split(';'); put(rest[0], { street, code, city, region, country }); }
      else if (all.startsWith('home page ')) put('home page', all.slice(10)); else if (kind === 'own') put('Shoe size', all.slice(10)); else put(rest[0], rest.slice(1).join(' '));
    });
    const p = F.person(o); book.people.set(p.id, p);
  });
  const firm = F.person({ id: id('bakery'), work: [{ id: 'w', value: { company: 'The Corner Bakery' } }], tel: [{ id: 't', label: 'main', value: '+49 431 98765' }], web: [{ id: 'u', label: 'home page', value: 'bakery.example.com' }], addr: [{ id: 'a', label: 'work', value: { street: 'Hafenstraße 12', code: '24103', city: 'Kiel', country: 'Germany' } }], labels: ['work'] });
  const taro = F.person({ id: id('taro'), name: { first: '太郎', last: '山田', firstSound: 'たろう', lastSound: 'やまだ' }, tel: [{ id: 't', label: 'mobile', value: '+81 90 1234 5678' }] });
  for (const p of [firm, taro]) book.people.set(p.id, p);
  return F.write(F.tidy(book));
}
C.sample = sample;
})();
