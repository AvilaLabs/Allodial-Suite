#!/usr/bin/env python3
"""Types the same touches on two keyboards in an emulator, and counts the words that are wrong in the end.

    compare.py SERIAL TOUCHES NAME=IME,TOP,ROW,SPACE ...

TOUCHES is what `measure touches` writes. TOP is the upper edge of the first row of letters in pixels, ROW the height of a row, and SPACE where
the middle of the space bar is, down. Keys are a tenth of the screen wide in both. A touch lands on the same place of the same key in both.
Install fingers.apk first, and see to it that neither keyboard shows a notice that a touch could open. LatinIME asks for the contacts until it
is allowed to read them. The answers of each keyboard are written to TOUCHES.NAME.
"""
import subprocess, sys

GAP, HOLD, PAUSE = 110, 45, 220  # from touch to touch, how long a finger stays, and before a space

serial, touches, boards = sys.argv[1], sys.argv[2], sys.argv[3:]


def adb(*a):
    return subprocess.run(["adb", "-s", serial, *a], capture_output=True, text=True, check=True).stdout


wide = int(adb("shell", "wm", "size").split()[-1].split("x")[0]) / 10
sentences, level = [], ""
for l in open(touches):
    t = l.rstrip("\n").split(" ")
    if t[0] == "l":
        level = t[1]
    elif t[0] == "s":
        sentences.append((level, l[2:].strip(), []))
    else:
        sentences[-1][2].append(t)


def script(top, row, space):
    out = []
    for _, s, ts in sentences:
        # The field and the keyboard need a moment, and a touch before that is lost without anybody being to blame.
        out += ["clear", "wait 1300"]
        for t in ts:
            if t[0] == "t":
                out += ["tap %.1f %.1f %d" % (float(t[1]) * wide, top + float(t[2]) * row, HOLD), "wait %d" % (GAP - HOLD)]
            else:
                out += ["wait %d" % PAUSE, "tap %.1f %.1f %d" % (5.5 * wide, space, HOLD), "wait %d" % (GAP - HOLD)]
        out += ["wait 250", "text"]
    return "\n".join(out) + "\n"


def wrong(truth, got):
    """How many words of the first have no partner in the second, in the right order."""
    a, b = truth.lower().split(), got.lower().split()
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        corner, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            corner, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, corner + (x != y))
    return min(row[-1], len(a))


for b in boards:
    name, rest = b.split("=")
    ime, top, row, space = rest.split(",")
    open(touches + ".do", "w").write(script(float(top), float(row), float(space)))
    adb("push", touches + ".do", "/data/local/tmp/do.txt")
    adb("shell", "ime", "set", ime)
    said = adb("shell", "am", "instrument", "-w", "-e", "file", "/data/local/tmp/do.txt", "org.avilalabs.fingers/.Fingers")
    answers = [l.split("\t")[0] for l in adb("shell", "cat", "/sdcard/Android/data/org.avilalabs.fingers/files/answers.txt").splitlines()]
    if ime not in adb("shell", "settings", "get", "secure", "default_input_method"):
        sys.exit(name + ": Android went back to another keyboard on the way, so this says nothing")
    if len(answers) != len(sentences):
        sys.exit("only %d of %d answers: %s" % (len(answers), len(sentences), said))
    if sum(not a.strip() for a in answers) > 1:
        sys.exit("%s: some answers are empty, so something else was in front of the field. Look at the screen." % name)
    open(touches + "." + name, "w").write("".join("%s\t%s\t%s\n" % (l, s, g) for (l, s, _), g in zip(sentences, answers)))
    for l in dict.fromkeys(x[0] for x in sentences):
        n = bad = 0
        for (m, s, _), g in zip(sentences, answers):
            if m == l:
                n += len(s.split())
                bad += wrong(s, g)
        print("%-10s %-9s %4d words, %5.2f %% wrong" % (name, l, n, 100 * bad / n), flush=True)
