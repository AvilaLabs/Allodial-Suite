// The first start, as a finger does it. Both tests on the emulator begin with it, with their own ways to press and to look.
export const PART = /^Part of the code is missing/;
export async function begin({ gone = async () => {}, press, type, noKeys, screen, touch, sleep, sees, picture = async () => {} }, code, name, them) {
  const bring = async () => {
    await press(them ? 'I have an invitation' : 'I have a server code', 900);
    await press(them ? 'Paste it' : 'Paste the code'); await press(/^Paste the message or the code/);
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
  };
  await picture('welcome');
  if (them) await bring();
  await press('I’m new', 5500); await sees('it says what a key is', 'An account you own'); await picture('one');
  await press('Next', 5500); await sees('and that any website can accept it', 'One key for any website'); await picture('sites');
  await press('Next', 2500); await sees('and that no one can reset it', 'You write them on paper. No one can reset them.'); await picture('reset');
  await press('Create my key', 4500); await sees('the words are the key', 'These 12 words are your key'); await picture('words');
  const mine = [];
  for (const m of screen().map((n) => /^Word (\d+), (\S+)$/.exec(n.says)).filter(Boolean)) mine[m[1] - 1] = m[2];
  await press('I wrote it down', 1500); await picture('prove');
  const asked = screen().map((n) => /^Word (\d+)\b/.exec(n.says)).filter(Boolean).map((m) => mine[m[1] - 1]), letters = screen().filter((n) => /^[a-z]$/.test(n.says));
  for (const w of asked) {
    for (const l of w.slice(0, 4)) { const k = letters.find((n) => n.says === l); if (k) touch(k); }
    await sleep(300);
    await press(w, 500, true);
  }
  if (!them) { await sees('then it asks how to reach people', 'Connect with people'); await picture('connect'); await bring(); }
  await sees('it says what a hot seed is, by itself', 'This is a hot seed'); await picture('hot'); await press('Continue', 1200);
  await sees('the key opens Messages', 'Your key now opens Messages'); await sleep(1500); await picture('opens');
  await press('Open Messages', 1500);
  // The keyboard is offered for the whole phone.
  await press('Not now', 1500);
  return { mine, asked };
}
