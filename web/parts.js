// The parts of each program, in the order in which they need each other. Drive gets a program when somebody uses it for the first time,
// so that it starts without them. Each has one file of styles with its own name. `needs` come before it, and `with` are only for a few
// things in it, so they come after it is open.
'use strict';

const PARTS = {
  docs: { parts: 'format merge edit review math convert docx paste draw layout editor ui tools palette cards writing' },
  sheets: { parts: 'base numbers parse calc functions science money regex pivot file book things excel xlsx csv ui chart grid field view clip sample sheets panels tools print' },
  forms: { with: ['sheets'], parts: 'base fill sent file merge edit sums out samples ui builder results forms' },
  contacts: { parts: 'format merge book find same vcard csv signature given ui list person panels contacts sample' },
  calendar: { parts: 'time repeat file ics post words book ui views form calendar sample' },
  notes: { with: ['docs'], parts: 'format merge edit find convert draw board writer pen ui' },
  slides: { needs: ['docs'], parts: 'format themes merge edit forms convert pptx-read pptx-write draw write clip desk stage ui side show' },
  photos: { parts: 'format merge book read dates towns learnt find write edit layout given plan unzip takeout ui library known grid editor viewer albums show bring photos drive' },
  mail: { needs: ['contacts', 'calendar'], parts: 'words files workers box sync ui signs rich providers letter compose setup mail drive' },
  pdf: { parts: 'base names parse write filters color jpeg jpegwrite jbig2 glyphs fonts content pictures draw text looks engine edit fields marks pages blackout hidden merge take sample ui view tools panels pdf' },
};
