#!/usr/bin/env python3
"""Makes phone/assets/emoji.txt from the lists of Unicode: emoji-test.txt has their order, and the annotations of the CLDR what people call them.

    emoji.py emoji-test.txt annotations.json annotationsDerived.json > emoji.txt

A line that begins with # names a group. The others have the emoji, its name and more words for it. Skin tones are left out here, and those that
can have one are marked with a * in front of the name, so that the keyboard puts them on itself.
"""
import json, re, sys

test, a, b = sys.argv[1:4]
words = {}
for f in (b, a):
    d = json.load(open(f, encoding="utf-8"))
    d = d.get("annotations", d.get("annotationsDerived"))["annotations"]
    for k, v in d.items():
        words[k.replace("\ufe0f", "")] = v
TONES = [chr(c) for c in range(0x1F3FB, 0x1F400)]
lines = open(test, encoding="utf-8").read().splitlines()
toned = set()
for l in lines:
    m = re.match(r"[0-9A-F ]+; fully-qualified +# (\S+) E[0-9.]+ (.*)", l)
    if m and any(t in m[1] for t in TONES):
        plain = m[1]
        for t in TONES:
            plain = plain.replace(t, "")
        # one tone, and not two people who each have their own
        if sum(m[1].count(t) for t in TONES) == 1:
            toned.add(plain.replace("\ufe0f", ""))
for l in lines:
    if l.startswith("# group: "):
        g = l[9:]
        if g != "Component":
            print("#" + g)
        continue
    # Newer ones than 15.1 aren't on most phones yet.
    m = re.match(r"[0-9A-F ]+; fully-qualified +# (\S+) E([0-9.]+) (.*)", l)
    if not m or any(t in m[1] for t in TONES) or float(m[2]) > 15.1:
        continue
    w = words.get(m[1].replace("\ufe0f", ""), {})
    name = m[3]
    more = [x for x in w.get("default", []) if x != name]
    print(m[1] + "\t" + ("*" if m[1].replace("\ufe0f", "") in toned else "") + name + "\t" + ", ".join(more))
