// A calendar to look at. Its events lie around today, so there is always something to see.
'use strict';

(() => {
const { dayText, weekStart, forDays, forTimes, cleanEvent, cleanCal, here, tag, DAY } = Calendar;
Calendar.sample = function sample(today = Math.floor(Calendar.toWall(here(), Calendar.now()) / DAY)) {
  const d = Calendar.readFile(Calendar.blank()), m = weekStart(today, 1), zone = here(), cals = new Map(), events = new Map();
  for (const [i, c] of [{ cal: 'home', name: 'My calendar', color: 'green' }, { cal: 'work', name: 'Bakery', color: 'blue' }, { cal: 'house', name: 'Family', color: 'orange' }, { cal: 'days', name: 'Birthdays', color: 'pink' }].entries()) cals.set(c.cal, cleanCal({ ...c, order: i }));
  const put = (cal, title, when, more) => { const e = cleanEvent({ id: tag(), cal, title, ...when, ...more }); events.set(e.id, e); };
  const at = (day, a, b) => { const t = (s) => { const [x, y] = s.split(':'); return +x * 60 + +y; }; return forTimes((m + day) * DAY + t(a), (m + day) * DAY + t(b) + (t(b) <= t(a) ? DAY : 0), zone); }, all = (a, b = a) => forDays(m + a, m + b);
  const back = -28;
  put('work', 'Morning baking', at(back, '05:30', '09:00'), { repeat: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', skip: [dayText(m + 3)] });
  put('work', 'Flour delivery', at(back + 1, '09:30', '10:00'), { repeat: 'FREQ=WEEKLY;BYDAY=TU', place: 'Back door', remind: [10] });
  put('work', 'Plan the week', at(back, '10:00', '11:00'), { repeat: 'FREQ=WEEKLY;BYDAY=MO', notes: 'Who works when, what runs out, and what sold best.' });
  put('work', 'Talk with the bank', at(3, '11:00', '12:00'), { place: '14 Market Street', notes: 'Bring the numbers from last quarter.\nhttps://example.org/numbers', remind: [60] });
  put('work', 'New oven comes', at(3, '14:00', '16:30'), { color: 'red', place: 'Bakery' });
  put('work', 'Taste the winter menu', at(2, '13:30', '15:00'), { guests: { 'mira@example.org': { name: 'Mira', answer: 'yes' }, 'jonas@example.org': { name: 'Jonas' } } });
  put('work', 'Trade fair', all(15, 17), { place: 'Hall 4', free: undefined });
  put('home', 'Yoga', at(back + 2, '18:30', '19:45'), { repeat: 'FREQ=WEEKLY;BYDAY=WE' });
  put('home', 'Dentist', at(1, '15:15', '16:00'), { place: '3 Station Road', remind: [120] });
  put('home', 'Lunch with Ana', at(4, '12:30', '14:00'), { place: 'Café Nord' });
  put('home', 'Call Bo', at(4, '13:00', '13:30'));
  put('home', 'Dinner at Mira’s', at(5, '19:00', '23:00'));
  put('house', 'Swimming', at(back + 5, '10:00', '11:30'), { repeat: 'FREQ=WEEKLY;BYDAY=SA' });
  put('house', 'School play', at(3, '17:00', '18:30'), { place: 'School hall' });
  put('house', 'Trip to the coast', all(11, 13), { free: true });
  put('house', 'Bins', all(back + 1), { repeat: 'FREQ=WEEKLY;INTERVAL=2', free: true });
  put('days', 'Ana’s birthday', all(4), { repeat: 'FREQ=YEARLY', free: true });
  put('days', 'Theo’s birthday', all(19), { repeat: 'FREQ=YEARLY', free: true });
  return Calendar.writeFile({ ...d, cals, events });
};
})();
