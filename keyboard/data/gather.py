#!/usr/bin/env python3
"""Fetches the texts that the language data is counted from, and the ones it is tested with, and brings each to one sentence a line.

    gather.py FOLDER [--here]     about 150 MB go over the line, or none with --here, which takes what is in FOLDER/raw

Nothing of this goes into the repository. SOURCES.md says where it is from and under which license. The tests are taken out of the
texts that are counted: whole sentences for the swipes, and half of the ones that people wrote on phones is kept for the last report.
"""
import bz2, hashlib, json, os, re, subprocess, sys, zipfile
from collections import defaultdict

FOLDER = sys.argv[1]
RAW = os.path.join(FOLDER, "raw")
os.makedirs(RAW, exist_ok=True)
AOSP = "https://android.googlesource.com/platform/packages/inputmethods/LatinIME/+/refs/heads/main/dictionaries/en_US_wordlist.combined.gz?format=TEXT"
VOICE = "https://raw.githubusercontent.com/common-voice/common-voice/main/server/data/en/"
TASKS = "https://raw.githubusercontent.com/google-research-datasets/Taskmaster/master/"
SWIPES = "https://huggingface.co/datasets/futo-org/swipe.futo.org/resolve/main/"
TALKS = ["tm1-self.json", "tm1-woz.json"] + [f"tm2-{n}.json" for n in "flights food-ordering hotels movies music restaurant-search sports".split()]


def raw(name):
    return os.path.join(RAW, name)


def fetch(name, url, *more):
    if os.path.exists(raw(name)):
        return
    if "--here" in sys.argv:
        sys.exit(f"{name} isn't in {RAW}")
    subprocess.run(["curl", "-fsSL", "--compressed", *more, "-o", raw(name) + ".part", url], check=True)
    os.rename(raw(name) + ".part", raw(name))


def fetch_all():
    fetch("aosp_en_US.b64", AOSP) if not os.path.exists(raw("aosp_en_US.gz")) else None
    if not os.path.exists(raw("aosp_en_US.gz")):
        import base64
        open(raw("aosp_en_US.gz"), "wb").write(base64.b64decode(open(raw("aosp_en_US.b64"), "rb").read()))
    import gzip
    open(os.path.join(FOLDER, "aosp.txt"), "wb").write(gzip.open(raw("aosp_en_US.gz")).read())
    fetch("tatoeba.tsv.bz2", "https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2")
    fetch("cv-collector.txt", VOICE + "sentence-collector.txt")
    fetch("cv-wiki.txt", VOICE + "wiki.en.rerun-2021-11.txt")
    fetch("cv-wiki0.txt", VOICE + "wiki.en.txt")
    fetch("tm1-self.json", TASKS + "TM-1-2019/self-dialogs.json")
    fetch("tm1-woz.json", TASKS + "TM-1-2019/woz-dialogs.json")
    for n in TALKS[2:]:
        fetch(n, TASKS + "TM-2-2020/data/" + n[4:])
    fetch("masc.zip", "http://www.anc.org/MASC/download/masc_500k_texts.zip")
    fetch("enron.zip", "https://www.keithv.com/software/enronmobile/enronmobile.zip")
    fetch("swipe-dev.jsonl", SWIPES + "dev.jsonl", "-r", "0-15000000")
    # pieces from all over the file, since it goes person by person
    for i in range(1, 13):
        at = i * 269612671 // 13
        fetch(f"part-{i}.jsonl", SWIPES + "test.jsonl", "-r", f"{at}-{at + 1400000}")


SPACE = re.compile(r"\s+")


def tidy(s):
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("`", "'").replace("\u201c", '"').replace("\u201d", '"').replace("\u2026", "...")
    return SPACE.sub(" ", s).strip()


def bare(s):
    return re.sub(r"[^a-z]+", " ", s.lower()).strip()


def swipes(name, take):
    """word, what stood before it, the size of the keys and the points, a swipe a line"""
    out, sentences = [], set()
    for f in take:
        for line in open(raw(f), encoding="utf-8"):
            try:
                r = json.loads(line)
            except ValueError:
                continue  # the first and last line of a piece are cut
            sentences.add(bare(tidy(r["sentence"])))
            words = r["sentence"].split()
            i = r["word_idx"]
            if r["potentially_invalid_sentence"] or i >= len(words) or words[i] != r["word"]:
                continue
            word = tidy(r["word"]).strip(".,!?;:\"()")
            if len(bare(word)) < 2 or not re.fullmatch(r"[A-Za-z']+", word) or len(r["data"]) < 3:
                continue
            t0 = r["data"][0]["t"]
            pts = " ".join(f"{p['x'] * 10:.3f},{p['y'] * 3:.3f},{p['t'] - t0}" for p in r["data"])
            out.append("\t".join([word, tidy(" ".join(words[:i])), r["session"], f"{r['canvas_height'] / 3 / (r['canvas_width'] / 10):.3f}", pts]))
    open(os.path.join(FOLDER, name), "w", encoding="utf-8").write("\n".join(out) + "\n")
    print(name, len(out))
    return sentences


def main():
    fetch_all()
    out = lambda n: open(os.path.join(FOLDER, n), "w", encoding="utf-8")
    held = swipes("swipe-dev.txt", ["swipe-dev.jsonl"]) | swipes("swipe-test.txt", [f"part-{i}.jsonl" for i in range(1, 13)])

    # What people wrote on phones with small keys: half for the choices that were made here, half only for the report.
    dev, test = [], []
    with zipfile.ZipFile(raw("enron.zip")) as z:
        for line in z.read("enronmobile/mobile_orig.txt").decode("utf-8", "replace").splitlines():
            i, _, s = line.partition("\t")
            s = tidy(s)
            held.add(bare(s))
            (test if hashlib.sha256(i.encode()).digest()[0] & 1 else dev).append(s)

    # Sentences that people wrote for others who learn a language. They are full of the same two names.
    seen, plain, day = set(), [], []
    for line in bz2.open(raw("tatoeba.tsv.bz2"), "rt", encoding="utf-8"):
        s = tidy(line.rstrip("\n").split("\t")[2])
        b = bare(s)
        if not b or b in held or b in seen:
            continue
        seen.add(b)
        h = hashlib.sha256(b.encode()).digest()
        # a thousand for a second test, none of them with a twin that only has another name in it
        if h[0] == 7 and h[1] < 46 and re.search(r"\b(tom|mary)\b", b) is None:
            day.append(s)
            continue
        n = 1 if re.search(r"\b(tom|mary|boston|australia)\b", b) is None else 0
        if n or h[2] < 13:
            plain.append(s)
    out("test-day.txt").write("\n".join(day) + "\n")
    out("dev.txt").write("\n".join(dev) + "\n")
    out("test.txt").write("\n".join(test) + "\n")

    for line in open(raw("cv-collector.txt"), encoding="utf-8"):
        s = tidy(line)
        if s and bare(s) not in held:
            plain.append(s)
    out("everyday.txt").write("\n".join(plain) + "\n")

    talk = []
    for n in TALKS:
        for d in json.load(open(raw(n), encoding="utf-8")):
            for u in d["utterances"]:
                s = tidy(u["text"])
                if s and bare(s) not in held:
                    talk.append(s)
    # The same orders are placed again and again, so that a sentence only counts once.
    out("talk.txt").write("\n".join(dict.fromkeys(talk)) + "\n")

    mixed = []
    with zipfile.ZipFile(raw("masc.zip")) as z:
        for n in sorted(z.namelist()):
            if not n.endswith(".txt") or "/email/" in n or "/spam/" in n or "/technical/" in n:
                continue
            text = z.read(n).decode("utf-8", "replace")
            for part in re.split(r"\n\s*\n", text):
                for s in re.split(r"(?<=[.!?])\s+", tidy(part)):
                    if len(s) > 3 and bare(s) not in held:
                        mixed.append(s)
    out("mixed.txt").write("\n".join(mixed) + "\n")

    wiki = []
    for n in ("cv-wiki.txt", "cv-wiki0.txt"):
        for line in open(raw(n), encoding="utf-8"):
            s = tidy(line)
            if s and bare(s) not in held:
                wiki.append(s)
    out("wiki.txt").write("\n".join(dict.fromkeys(wiki)) + "\n")
    for n, l in (("dev", dev), ("test", test), ("test-day", day), ("everyday", plain), ("talk", talk), ("mixed", mixed), ("wiki", wiki)):
        print(n, len(l), sum(len(s.split()) for s in l))


main()
