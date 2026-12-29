#!/usr/bin/env python3
"""Tries in an emulator what the keyboard does with a file that was changed, that comes from elsewhere, or whose key is gone.

    store.py SERIAL

It needs a keyboard that was built with TRY=1, since the files of another can't be reached, and fingers.apk. All that the keyboard has learned
in this emulator is deleted.
"""
import hashlib, re, subprocess, sys, time

ADB = ["adb", "-s", sys.argv[1]]
APP = "org.avilalabs.allodialkeyboard"
FILE = "/data/user/0/%s/no_backup/learned.sealed" % APP
SENTENCE = "we will meet zorvik at the station and then go home with zorvik to eat some bread and cheese "


def adb(*a):
    return subprocess.run([*ADB, *a], capture_output=True).stdout


def inside(*a):
    return adb("exec-out", "run-as", APP, *a)


def file():
    return inside("cat", FILE) if inside("ls", FILE).strip().endswith(b"sealed") else b""


def put(b):
    inside("mkdir", "-p", FILE.rsplit("/", 1)[0])
    subprocess.run([*ADB, "shell", "cat > /data/local/tmp/sealed && chmod 644 /data/local/tmp/sealed"], input=b)
    inside("cp", "/data/local/tmp/sealed", FILE)
    adb("shell", "rm", "/data/local/tmp/sealed")
    assert file() == b, "the file isn't there as it should be"


def stop():
    adb("shell", "am", "force-stop", APP)
    adb("shell", "ime", "enable", APP + "/.Service")
    adb("shell", "ime", "set", APP + "/.Service")
    time.sleep(2)


def anew():
    adb("shell", "pm", "clear", APP)
    stop()


def write():
    """Types the sentence on the keys, where they are on a screen of 1080 by 2400, and leaves the field."""
    keys = {c: (i + x + 0.5, y) for y, (x, r) in enumerate([(0, "qwertyuiop"), (0.5, "asdfghjkl"), (1.5, "zxcvbnm")]) for i, c in enumerate(r)}
    keys[" "] = (5.5, 3)
    do = ["clear", "wait 2500"]
    for c in SENTENCE:
        x, y = keys[c]
        do += ["tap %d %d 40" % (x * 108, 1696 + (y + 0.5) * 141.75), "wait 60"]
    do += ["wait 500", "text"]
    subprocess.run([*ADB, "shell", "cat > /data/local/tmp/do.txt"], input="\n".join(do).encode() + b"\n")
    adb("shell", "am", "instrument", "-w", "-e", "file", "/data/local/tmp/do.txt", "org.avilalabs.fingers/.Fingers")
    got = adb("shell", "cat", "/sdcard/Android/data/org.avilalabs.fingers/files/answers.txt").decode()
    if got.lower().count("zorvik") != 2:
        sys.exit("the emulator lost touches, so this says nothing about the seal: " + got)
    adb("shell", "input", "keyevent", "KEYCODE_HOME")
    time.sleep(3)


def page():
    """What the app says that it has learned."""
    def screen():
        adb("shell", "uiautomator", "dump", "/data/local/tmp/screen.xml")
        return adb("shell", "cat", "/data/local/tmp/screen.xml").decode()

    adb("shell", "am", "start", "-W", "-n", APP + "/.MainActivity")
    time.sleep(3)
    for _ in range(6):
        s = screen()
        m = re.search(r'text="What it has learned"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', s)
        if m:
            x0, y0, x1, y1 = map(int, m.groups())
            adb("shell", "input", "tap", str((x0 + x1) // 2), str((y0 + y1) // 2))
            time.sleep(2)
            return screen()
        adb("shell", "input", "swipe", "500", "1500", "500", "900", "300")
        time.sleep(1)
    sys.exit("the page with what was learned can't be found")


def check(what, ok):
    print("%-70s %s" % (what, "ok" if ok else "FAILED"), flush=True)
    failed.append(what) if not ok else None


failed = []
knows, shut = lambda s: "zorvik" in s.lower(), lambda s: "opened" in s

anew()
write()
mine = file()
check("there is a file after something was learned", len(mine) > 28)
check("the word can't be read in it", b"orvik" not in mine)
stop()
s = page()
check("it is read again after a new start", knows(s) and not shut(s))
write()
later = file()
check("it is written anew, with other random bytes", len(later) > 28 and later[:12] != mine[:12])


def refused(what):
    before = hashlib.sha256(file()).digest()
    stop()
    write()
    check(what + " isn't written over", hashlib.sha256(file()).digest() == before)
    s = page()
    check(what + " isn't opened, and the app says so", shut(s) and not knows(s))


stop()
b = bytearray(later)
b[len(b) // 2] ^= 1
put(bytes(b))
refused("a file with one bit changed")

anew()
put(later)
refused("a file whose key is gone")

anew()
write()
check("another start has another key and a file of its own", len(file()) > 28)
adb("shell", "am", "force-stop", APP)
put(later)
refused("a file that was sealed with another key")

sys.exit("%d failed" % len(failed) if failed else 0)
