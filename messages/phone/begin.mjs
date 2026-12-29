// The first start, as a finger does it. Both tests on the emulator begin with it, with their own ways to press and to look.
export const PART = /^This is only a part of the code/;
export async function begin({ gone = async () => {}, press, type, noKeys, screen, touch, sleep, sees, picture = async () => {} }, code, name, them) {
  await press(them ? 'Somebody invited me' : 'I want to invite somebody', 900);
  await press(them ? 'Paste it' : 'Paste the code'); await press(/^The whole message/);
  // Half of it first. The field stays with what is in it, and says what is wrong until more comes.
  const half = Math.floor(code.length / 2);
  await type(code.slice(0, half)); await press('Use it', 1500);
  await sees('half a code is told as such', PART); await sees('and is still in the field', code.slice(0, half)); await picture('half');
  await type(code.slice(half)); await gone('the rest of it takes that away', PART);
  await press('Use it', 1500);
  await press('Your name', 700, true); await type(name); await noKeys();
  if (them) { await press('Who invited you?', 700); await type(them); await noKeys(); }
  await picture('names');
  await press('Next', 900); await picture('need');
  await press('This is my first one', 5500); await sees('it says what a key is', 'An account you own'); await picture('one');
  await press('Next', 2500); await sees('and that nobody can reset it', 'Nobody can reset it'); await picture('reset');
  await press('On this phone', 4500); await sees('the key is there', 'This is your Allodial Key'); await picture('made');
  await press('Write it down', 2000); await picture('write');
  const mine = [];
  for (const m of screen().map((n) => /^Word (\d+), (\S+)$/.exec(n.says)).filter(Boolean)) mine[m[1] - 1] = m[2];
  await press('They\'re on my paper', 1500); await picture('prove');
  const asked = screen().map((n) => /^Word (\d+)\b/.exec(n.says)).filter(Boolean).map((m) => mine[m[1] - 1]), letters = screen().filter((n) => /^[a-z]$/.test(n.says));
  for (const w of asked) {
    for (const l of w.slice(0, 4)) { const k = letters.find((n) => n.says === l); if (k) touch(k); }
    await sleep(300);
    await press(w, 500, true);
  }
  await sees('the key opens Messages, and it goes on by itself', 'Your key now opens Messages'); await sleep(1500); await picture('opens');
  await press('Open Messages', 1500);
  return { mine, asked };
}
