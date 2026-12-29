"""Makes the list of words for the word games, and packs it.

  python3 -I messages/words/words.py gather SCOWL ENABLE    writes list.txt, from the two lists that LICENSE.txt names
  python3 -I messages/words/words.py pack                   writes packed.bin, from list.txt

SCOWL is the unpacked folder scowl-2020.12.07, and ENABLE the file enable1.txt. The words of both are taken together, with every
way to spell them, and those in more.txt are added. A word that most people know has a star behind it: letters are chosen so that
there are enough of these, and the app only ever suggests one of them. The words in quiet.txt never get a star. What is packed is
a part of the rules, so if it changes, `games::WORDS` in Rust has to change too.
"""
import glob
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
GOOD = re.compile('[a-z]{3,12}')


def lines(path):
    with open(path, encoding='latin-1') as f:
        return {w for w in f.read().split('\n') if GOOD.fullmatch(w)}


def gather(scowl, enable):
    def level(most, *which):
        files = [f for k in which for f in glob.glob(f'{scowl}/final/{k}-words.*')]
        return set().union(*(lines(f) for f in files if int(f.rsplit('.', 1)[1]) <= most))

    every = [os.path.basename(f).rsplit('-', 1)[0] for f in glob.glob(f'{scowl}/final/*-words.10')]
    more, quiet = lines(f'{HERE}/more.txt'), lines(f'{HERE}/quiet.txt')
    # Letters without a vowel are short for something there, and not a word.
    large = {w for w in level(70, *every) if re.search('[aeiouy]', w)} - lines(f'{HERE}/less.txt')
    known = level(40, 'english', 'american') - quiet
    words = sorted(large | lines(enable) | more | known)
    with open(f'{HERE}/list.txt', 'w') as f:
        f.writelines(w + ('*' if w in known else '') + '\n' for w in words)
    print(len(words), 'words, of which most people know', len(known))


def pack():
    """All words as a tree, each letter one byte: the letter, 32 if a word ends here, 64 if there is a longer one below, and 128 if
    another letter could stand here instead. What is below comes first. In front is the number of words, and at the end one bit
    for each of them, for those with a star."""
    with open(f'{HERE}/list.txt') as f:
        words = f.read().split()
    stars = [w.endswith('*') for w in words]
    words = [w.rstrip('*') for w in words]
    assert words == sorted(set(words))
    out = bytearray(len(words).to_bytes(4, 'big'))

    def tree(some, deep):
        heads = sorted({w[deep] for w in some})
        for c in heads:
            of = [w for w in some if w[deep] == c]
            ends = len(of[0]) == deep + 1
            below = of[ends:]
            out.append(ord(c) - 97 | ends << 5 | bool(below) << 6 | (c != heads[-1]) << 7)
            if below:
                tree(below, deep + 1)

    tree(words, 0)
    letters = len(out)
    bits = bytearray((len(words) + 7) // 8)
    for i, s in enumerate(stars):
        bits[i // 8] |= s << i % 8
    out += bits
    with open(f'{HERE}/packed.bin', 'wb') as f:
        f.write(out)
    print(len(words), 'words in', len(out), 'bytes,', letters, 'of them letters')


if __name__ == '__main__':
    if sys.argv[1] == 'gather':
        gather(*sys.argv[2:])
    pack()
