#!/usr/bin/env python3
"""Two browsers without a window call each other through a host on this computer, with sound and pictures that the pages make themselves.

    calls_page.py PROGRAM BROWSER FOLDER [SECONDS]

PROGRAM is the built allodial-messages, and FOLDER is made for this and deleted at the end. It uses the ports 7640, 7642 and 7643 of 127.0.0.1. The
picture has the time in it and there is a tone at each full second, so what arrives tells how long it took from one end to the other.
"""
import json, os, re, shutil, signal, subprocess, sys, threading, time

program, browser, folder = sys.argv[1:4]
seconds = int(sys.argv[4]) if len(sys.argv) > 4 else 20
if os.path.exists(folder):
    sys.exit(f"{folder} is there already")
os.makedirs(folder)
running, browsers = [], []


class Person:
    def __init__(self, n, name, code):
        self.lines, self.last = [], None
        self.p = subprocess.Popen([program, "person", f"{folder}/{name}", code, str(n), name, "1"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        running.append(self.p)
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        for line in self.p.stdout:
            if line.startswith("result "):
                self.last = json.loads(line[7:])
            else:
                self.lines.append(line.rstrip())

    def do(self, line, want):
        """Writes it again and again until the answer has what is wanted."""
        for _ in range(120):
            at = len(self.lines)
            self.p.stdin.write(line + "\n")
            self.p.stdin.flush()
            time.sleep(0.25)
            for l in self.lines[at:]:
                m = re.search(want, l)
                if m:
                    return m
        raise SystemExit(f"{line}: {self.lines[-3:]}")


def page(link, name):
    # The command may be a script around the browser, so all that it starts is ended together.
    browsers.append(subprocess.Popen([browser, "--headless=new", f"--user-data-dir={folder}/browser-{name}", "--no-first-run", "--disable-sync",
        "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "--disable-component-update", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--window-size=1280,800", link],
        start_new_session=True, stdout=subprocess.DEVNULL, stderr=open(f"{folder}/browser-{name}.log", "w")))


def middle(all, part=0.5):
    all = sorted(all)
    return round(all[min(len(all) - 1, int(len(all) * part))]) if all else None


try:
    host = subprocess.Popen([program, "host", f"{folder}/host", "7640", "127.0.0.1"], stdout=subprocess.PIPE, text=True)
    running.append(host)
    code = ""
    while not re.fullmatch(r"[a-z0-9:.]{60,}", code):
        code = host.stdout.readline().strip()
        if host.poll() is not None:
            sys.exit("The host didn't start.")
    a, b = Person(1, "Ana", code), Person(2, "Ben", code)
    a.do("state", '"ready":true')
    b.do("state", '"ready":true')
    a.p.stdin.write("invite|Ben\n")
    letters = a.do("state", '"letters":"([^"]+)"').group(1)
    b.p.stdin.write(f"accept|{letters}|Ana\n")
    b.p.stdin.flush()
    for p in (a, b):
        p.do("state", '"standing":"connected"')
    links = [p.do(f"calls|{port}", r"(http://\S+)").group(1) for p, port in ((a, 7642), (b, 7643))]
    page(links[1] + ":answer", "Ben")
    time.sleep(2)
    page(links[0] + ":call1", "Ana")
    time.sleep(seconds + 6)
    print(f"The computer had {os.getloadavg()[0]:.0f} things to do at once, and has {os.cpu_count()} processors.")
    for p, name in ((a, "Ana"), (b, "Ben")):
        if not p.last:
            print(name, "got nothing", p.lines[-2:], open(f"{folder}/browser-{name}.log").read()[-1500:])
            continue
        r = p.last
        # The first two seconds are left out, since the encoders are only starting then.
        first = r["pictures"][0][0] if r["pictures"] else 0
        seen = [x for x in r["pictures"] if x[0] > first + 2000]
        gaps = [y[0] - x[0] for x, y in zip(seen, seen[1:])]
        long = (seen[-1][0] - seen[0][0]) / 1000 if len(seen) > 1 else 1
        # A tone that comes late in the second before belongs to the next one.
        tones = r["beeps"][2:]
        print(f"{name}: picture {middle(x[1] for x in seen)} ms, 95 of 100 within {middle((x[1] for x in seen), .95)} ms, {len(seen) / long:.1f} per second, "
              f"{r['lines']} lines, longest gap {max(gaps, default=0)} ms, {sum(g > 200 for g in gaps)} over 200 ms")
        print(f"     voice {middle(tones)} ms, from {round(min(tones, default=0))} to {round(max(tones, default=0))} ms, {len(tones)} tones, {r['numbers']}")
finally:
    for p in browsers:
        os.killpg(p.pid, signal.SIGTERM)
        p.wait()
    for p in reversed(running):
        p.terminate()
    for p in running:
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill()
    # The browser goes on writing for a moment.
    for _ in range(20):
        shutil.rmtree(folder, ignore_errors=True)
        if not os.path.exists(folder):
            break
        time.sleep(0.25)
