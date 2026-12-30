"""Tries the desktop app on a screen that nobody sees. It needs xvfb-run, and gnome-keyring for a keyring of its own.

  cargo build -p allodial-drive && cargo build -p allodial-drive-app --features tried && python3 desktop/try.py [PICTURES]

With ALLODIAL_KEY=folder, the `host` folder of Allodial Key's repository, it also opens Drive with that app, which then has
the test words. It never asks the app that may be running on this computer. ONLY=server runs just that part."""

import hmac
import json
import os
import pathlib
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
PROGRAM = pathlib.Path(os.environ.get('CARGO_TARGET_DIR', ROOT / 'target')) / 'debug/allodial-drive-app'
PICTURES = sys.argv[1:] and pathlib.Path(sys.argv[1]).resolve()
PARTS = ('app', 'key', 'new', 'server', 'meet')  # they run at once
PORT = int(os.environ.get('PORT', 47118)) + PARTS.index(os.environ.get('INSIDE', 'app'))
FILE = "[...S.files.values()].find(f=>cur(f)?.name===%s)"


# The keyring gets a bus of its own, so it is never the one that belongs to somebody's desktop. Only the app writes to the
# output that is read here, and not what else runs on that bus.
RING = ['sh', '-c', 'exec 3>&1 >/dev/null; exec dbus-run-session -- sh -c "$0" "$@"',
        'printf test | gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1; exec "$0" "$@" >&3 3>&-']
# "abandon" eleven times and "about", and the first key Drive has with them.
WORDS = 'abandon ' * 11 + 'about'
# Presses a button in a window of the page.
# From the first page to the Allodial Key app.
FIRST = "(['I’ve used an Allodial app before','In the Allodial Key app'].forEach(t=>[...document.querySelectorAll('dialog button')].find(b=>b.textContent.startsWith(t)).click()),1)"
BUTTON = "([...document.querySelectorAll('dialog button')].find(b=>b.textContent==='%s').click(),1)"
ROOT_KEY = bytes.fromhex('61ebb87a093ba7c67f395150adb0a4a13df08db761db8aa05ce09dad254c4a38')


class App:
    def __init__(self, at: pathlib.Path, ring=True):
        self.at, home = at, at / 'home'
        (home / '.config').mkdir(parents=True, exist_ok=True)
        (home / 'Downloads').mkdir(exist_ok=True)
        (at / 'run').mkdir(mode=0o700, exist_ok=True)
        (home / '.config/user-dirs.dirs').write_text('XDG_DOWNLOAD_DIR="$HOME/Downloads"\n')
        env = {k: v for k, v in os.environ.items() if not k.startswith(('XDG_', 'DBUS_', 'WAYLAND_'))}
        env |= {'HOME': str(home), 'GDK_BACKEND': 'x11', 'NO_AT_BRIDGE': '1', 'CHOOSE': str(at / 'Files'), 'KEY_PORT': str(PORT),
                'XDG_RUNTIME_DIR': str(at / 'run'), 'DBUS_SESSION_BUS_ADDRESS': 'disabled:'}
        self.p = subprocess.Popen([*(RING if ring else []), PROGRAM, at / 'data'], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=open(at / 'log', 'a'), text=True)
        self.until('the page is there', "typeof S==='object'&&!!(S.ready||document.querySelector('dialog.start'))")

    def js(self, code: str):
        self.p.stdin.write(code.replace('\n', ' ') + '\n')
        self.p.stdin.flush()
        return json.loads(self.p.stdout.readline())

    def until(self, what: str, code: str, seconds: float = 20):
        end = time.time() + seconds
        while True:
            try:
                got = self.js(code)
            except json.JSONDecodeError:        # the page was loaded again
                got = None
            if got is True:
                return print('ok  ', what)
            if time.time() > end:
                self.picture('failed')
                sys.exit(f'BAD  {what}: {got}\n' + self.js('document.body.innerText')[-1500:])
            time.sleep(0.1)

    def picture(self, name: str):
        if PICTURES:
            time.sleep(0.5)
            subprocess.run(['import', '-window', 'root', PICTURES / f'app-{name}.png'], check=False)

    def close(self):
        self.p.stdin.write("real.desktop.close()\n")
        self.p.stdin.flush()
        check('it closes when it is asked to', self.p.wait(10) == 0)


def stop_hard(at: pathlib.Path):
    """Kills the app as if it had crashed. Only the one with this folder."""
    for p in pathlib.Path('/proc').glob('[0-9]*'):
        try:
            if (p / 'cmdline').read_bytes().split(b'\0')[:2] == [str(PROGRAM).encode(), str(at / 'data').encode()]:
                os.kill(int(p.name), signal.SIGKILL)
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            pass


def check(what: str, ok, more=''):
    if not ok:
        sys.exit(f'BAD  {what} {more}')
    print('ok  ', what)


def wait(what: str, ok, seconds: float = 20):
    end = time.time() + seconds
    while not ok():
        if time.time() > end:
            sys.exit(f'BAD  {what}')
        time.sleep(0.1)
    print('ok  ', what)


def still_there(p: pathlib.Path) -> bytes:
    try:
        return p.read_bytes()
    except FileNotFoundError:
        return b''


def read(p: pathlib.Path):
    return p.read_text() if p.exists() else None


class Key:
    """Somebody's Allodial Key app, or what answers in its place."""
    def __init__(self, who: str):
        self.p = subprocess.Popen(['node', pathlib.Path(__file__).parent.parent / 'web/tests/standin.mjs', str(PORT), who])
        wait(f'Allodial Key of {who} runs', lambda: socket.socket().connect_ex(('127.0.0.1', PORT)) == 0)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.p.kill()
        self.p.wait()


def own_key(at: pathlib.Path):
    """With a key that isn't kept, as anybody's own would be: first with a keyring and then without."""
    files = at / 'Files'
    files.mkdir(parents=True)
    mine = hmac.new(b'me', b'0', 'sha256').digest()  # what the stand-in gives
    h1, says = "document.querySelector('dialog.start h1')?.textContent", "document.querySelector('dialog.start')?.innerText"
    again = "([...document.querySelectorAll('dialog button')].find(b=>b.textContent.startsWith('Use Allodial Key')).click(),1)"

    def nowhere(when: str):
        all_files = [p for p in at.rglob('*') if p.is_file()]
        check(f'there are notes {when}', any('IndexedDB' in str(p) for p in all_files) and (files / '.allodial-drive/key').exists())
        # The database removes files of its own at any time.
        found = [str(p) for p in all_files if any(k in still_there(p) for k in (mine, mine.hex().encode()))]
        check('and the key is in none of them', not found, found)

    a = App(at)
    with Key('me'):
        a.js(FIRST)
        a.until('it asks whose key that is', f"/Did your own Allodial Key answer/.test({says})")
        a.js(BUTTON % 'Yes, it’s mine')
        a.until('it opens with Allodial Key', "S.ready&&S.how==='app'")
    a.js("addReal([new File(['mine'],'Mine.txt')])")
    a.js('real.desktop.choose()')
    wait('the folder has it', lambda: read(files / 'Mine.txt') == 'mine')
    a.until('and is safe', 'real.desktop.folder.safe&&S.safe')
    nowhere('while it runs')
    a.close()
    nowhere('afterwards')
    (files / 'More.txt').write_text('more')
    a = App(at)
    a.until('with a keyring it opens again without asking', "S.ready&&!document.querySelector('dialog.start')&&S.how==='app'")
    check('and says where the key is', a.js("(go('computers'),document.querySelector('#page').innerText)").count('in the keyring') == 1)
    a.until('and so does the folder', f"!!{FILE % '`More.txt`'}")
    check('the next key has to come from there too', 'new key' in a.js('real.nextKey(null).catch(e=>e.message)'))
    a.close()
    (files / 'Third.txt').write_text('third')
    a = App(at, ring=False)
    a.until('without one it asks', f"{h1}==='Open your files'")
    a.until('and the folder waits', 'real.desktop.folder?.at&&real.desktop.folder.id==null&&!real.desktop.folder.trouble')
    a.picture('locked')
    with Key('somebody else'):
        a.js(again)
        a.until('another Allodial Key doesn’t do', f"/That key doesn’t open your files/.test({says})")
        check('and opens nothing', a.js('!S.ready'))
        a.js(BUTTON % 'Back')
    with Key('me'):
        a.js(again)
        a.until('the right one does', "S.ready&&!document.querySelector('dialog.start')")
    a.until('also for the folder', f"!!{FILE % '`Third.txt`'}")
    a.until('all of it is safe', 'real.desktop.folder.safe&&S.safe')
    a.close()
    nowhere('without a keyring')
    a = App(at, ring=False)
    a.until('it asks the next time too', f"{h1}==='Open your files'")
    a.js('real.keys.leave()')
    a.until('and can forget everything without the key', f"{h1}==='Your files, and only yours'")
    wait('the folder as well', lambda: not (files / '.allodial-drive').exists())
    check('whose files stay', sorted(p.name for p in files.iterdir()) == ['Mine.txt', 'More.txt', 'Third.txt'])
    # A key that is made here, without the app of Allodial Key
    a.js(f"real.keys.choose('four quiet hedgehogs').then(()=>real.keys.words('{WORDS}'))")
    a.until('a key of its own opens it too', "S.ready&&S.how==='words'")
    a.js("addReal([new File(['by password'],'Password.txt')])")
    a.until('and is used', 'S.safe&&S.files.size>0')
    time.sleep(2)
    a.close()
    a = App(at, ring=False)
    a.until('the password is asked for', f"{h1}==='Welcome back'")
    a.picture('password')
    a.js("real.keys.password('something else 1').catch(e=>{window.said=e.message})")
    a.until('another one doesn’t do', "/isn't the password/.test(window.said)")
    a.js("real.keys.password('four quiet hedgehogs')")
    a.until('the right one does', f"S.ready&&!!{FILE % '`Password.txt`'}")
    a.js("loaded('form').then(()=>Forms.exports.html(Forms.write(Forms.sample()),'x')).then(b=>b.text()).then(t=>{window.sent=t})")
    a.until('a form can be made into a page to send', "/script-src 'sha256-/.test(window.sent)")
    a.close()


def new_key(at: pathlib.Path):
    """Somebody makes a key on the pages of the first start, with a keyring and then without one."""
    h1, page = "document.querySelector('dialog.start h1')?.textContent", "document.querySelector('dialog.start')?.innerText"
    press = "([...document.querySelectorAll('dialog button')].find(b=>b.textContent.startsWith('%s')).click(),1)"
    answer = "(document.querySelectorAll('.askfor input').forEach((f,i)=>{f.value=%s[i]}),1)"

    def made(a: App, name: str) -> str:
        a.until('it asks what somebody has', f"{h1}==='Your files, and only yours'")
        a.js(press % 'This is my first one')
        a.until('it says what a key is', f"{h1}==='An account you own'")
        a.js(press % 'Next')
        a.until('it says where a key opens something', f"{h1}==='One key for any website'")
        a.js(press % 'Next')
        check('it says that nobody can reset it', 'nobody can reset them' in a.js(page))
        a.picture(f'{name}-where')
        a.js(press % 'On this computer')
        a.until('there are words', f"{h1}==='These 12 words are your key'&&!document.querySelector('.waits')")
        words = a.js("[...document.querySelectorAll('.words li')].map(l=>l.textContent)")
        check('twelve of them', len(words) == 12)
        a.picture(f'{name}-words')
        a.js(press % 'My key is on paper')
        numbers = a.js("[...document.querySelectorAll('.askfor i')].map(e=>+e.textContent)")
        check('three are asked for', len(set(numbers)) == 3)
        right = [words[n - 1] for n in numbers]
        a.js(answer % json.dumps(['', *right[1:]]))
        a.js(press % 'Continue')
        check('one that is missing is noticed', 'is missing' in a.js(page))
        a.js(answer % json.dumps(right))
        a.picture(f'{name}-three')
        a.js(press % 'Continue')
        return ' '.join(words)

    def forgotten(a: App, words: str, name: str):
        a.until('it says that this is a hot seed', f"{h1}==='This is a hot seed'")
        a.picture(f'{name}-hot')
        a.js(press % 'Continue')
        a.until('the key opens Drive', f"{h1}==='Your key now opens Drive'")
        check('and shows none', not any(' '.join(words.split()[i:i + 2]) in a.js(page) for i in range(11)))
        a.picture(f'{name}-opens')
        a.js(press % 'Open Drive')
        a.until('Drive opens', "S.ready&&!document.querySelector('dialog.start')&&S.how==='words'")

    def nowhere(words: str):
        found = [str(p) for p in at.rglob('*') if p.is_file() and words.encode() in still_there(p)]
        check('the words are in no file', not found, found)

    a = App(at)
    a.until('the keyring is there', "S.kept===true")
    words = made(a, 'ring')
    forgotten(a, words, 'ring')
    check('no password was asked for, as the keyring keeps the key', a.js('S.kept&&!S.password'))
    a.js("addReal([new File(['mine'],'Mine.txt')])")
    a.until('a file is safe', 'S.safe&&S.files.size>0')
    time.sleep(2)
    a.close()
    nowhere(words)
    a = App(at)
    a.until('it opens again without asking', f"S.ready&&!document.querySelector('dialog.start')&&!!{FILE % '`Mine.txt`'}")
    a.close()
    (at / 'bare').mkdir()
    b = App(at / 'bare', ring=False)
    words = made(b, 'bare')
    b.until('without a keyring it asks for a password', f"{h1}==='Choose a password'")
    b.picture('bare-password')
    b.js("(document.querySelectorAll('dialog .secret').forEach(f=>{f.value='four quiet hedgehogs'}),1)")
    b.js(press % 'Continue')
    forgotten(b, words, 'bare')
    time.sleep(2)
    b.close()
    nowhere(words)
    b = App(at / 'bare', ring=False)
    b.until('and for the same one the next time', f"{h1}==='Welcome back'")
    b.close()


class Server:
    """A server of somebody's own, as the program for the terminal runs it."""
    def __init__(self, folder: pathlib.Path, meetings=()):
        self.meetings = meetings
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            self.address = '127.0.0.1:%d' % s.getsockname()[1]
        self.folder, self.p = folder, None
        self.code = next(line for line in self.start() if line.startswith('allodrive1'))

    def start(self):
        self.p = subprocess.Popen([PROGRAM.with_name('allodial-drive'), 'serve', self.folder, self.address, *self.meetings], stdout=subprocess.PIPE, text=True)
        said = []
        while not (said and said[-1].startswith('Stop with')):
            said.append(self.p.stdout.readline().strip())
        return said

    def kill(self):
        self.p.kill()
        self.p.wait()


def meeting(at: pathlib.Path):
    """A meeting has a window of its own, with the page that is inside of the app."""
    server = Server(at / 'server', ['http://127.0.0.1:7392'])
    try:
        a = App(at / 'one')
        a.js('real.keys.look()')
        a.until('it opens', "S.ready&&!document.querySelector('dialog.start')")
        a.js("(go('storage'),Servers.sheet('storage'),1)")
        a.js(BUTTON % 'Use my own server')
        a.js(f"(document.querySelector('textarea.server-code').value='{server.code}',1)")
        a.js(BUTTON % 'Connect')
        a.until('it connects', "!!document.querySelector('dialog.server')&&/sent there|Connected/.test(document.querySelector('dialog.server').innerText)")
        a.js("([...document.querySelectorAll('dialog.server button')].find(b=>/^(Move|Use|Go|Done|Connect)/.test(b.textContent))?.click(),1)")
        a.until('its files are there', "!!Servers.away()&&S.safe", 60)
        a.js("(window.was=window.open,window.open=(...x)=>window.itsWindow=was.call(window,...x),Meetings.start(),1)")
        a.until('the window opens as the one who leads', "/Your meeting/.test(window.itsWindow?.document?.body?.innerText)")
        a.until('it hears and sees', "!!itsWindow.meeting.media.tracks.voice&&!!itsWindow.meeting.media.tracks.camera")
        a.js("((i,w)=>{i.value='Ann';i.dispatchEvent(new w.Event('input'));i.form.requestSubmit();return 1})(itsWindow.document.querySelector('input'),itsWindow)")
        a.until('it is in', "!!itsWindow.document.querySelector('.room')")
        time.sleep(2)
        a.picture('meeting')
        a.js("(itsWindow.meeting.leave(),1)")
        a.until('and out again', "/You left/.test(itsWindow.document.body.innerText)")
        a.js("(itsWindow.close(),1)")
        a.close()
    finally:
        server.kill()


def two_computers(at: pathlib.Path):
    """Two of these apps with a folder each, and a server between them."""
    one, two = at / 'one', at / 'two'
    (one / 'Files').mkdir(parents=True)
    (two / 'Files').mkdir(parents=True)
    for i in range(20):
        (one / 'Files' / f'{i}.txt').write_text(f'number {i}')
    large = os.urandom(12_000_000)
    (one / 'Files/Large.bin').write_bytes(large)
    server = Server(at / 'server')
    says, opened = "document.querySelector('dialog.start')?.innerText", "S.ready&&!document.querySelector('dialog.start')"
    code = f"(document.querySelector('textarea.server-code').value='{server.code}',1)"
    foot = "document.querySelector('#foot').textContent"

    def names(p: pathlib.Path):
        return {f.name: f.read_bytes() for f in (p / 'Files').iterdir() if f.is_file()}

    try:
        a = App(one)
        a.js('real.keys.look()')
        a.until('the first one opens', opened)
        a.js('real.desktop.choose()')
        a.until('with a folder', 'real.desktop.folder?.safe&&real.desktop.folder.files===21&&S.safe', 60)
        a.until('all of it is on this computer', f"{foot}.includes('Saved on this computer')")
        a.js("(go('storage'),Servers.sheet('storage'),1)")
        a.js(BUTTON % 'Use my own server')
        a.js(code)
        a.js(BUTTON % 'Connect')
        a.until('it connects and asks first', "/21 files, .* will be sent there, encrypted/.test(document.querySelector('dialog.server')?.innerText)")
        a.picture('server')
        a.js(BUTTON % 'Move them')
        time.sleep(0.4)
        server.kill()
        (one / 'Files/Meanwhile.txt').write_text('while they moved')
        time.sleep(3)
        server.start()
        a.until('they are on the server, those of the folder too',
                f"/[1-9a-f]/.test(S.place.at)&&S.place.at===S.place.notes&&S.safe&&real.desktop.folder.safe&&!!{FILE % '`Meanwhile.txt`'}&&{foot}.includes('Everything is safe')", 120)
        a.picture('moved')

        b = App(two)
        b.js("([...document.querySelectorAll('dialog button')].find(b=>b.textContent.startsWith('My files are on a server')).click(),1)")
        b.js(code)
        b.js(BUTTON % 'Connect')
        b.until('the second one connects at its first start', f"/Connected to 127/.test({says})")
        b.js('real.keys.look()')
        b.until('and has the same files', f"{opened}&&!!{FILE % '`Meanwhile.txt`'}&&!!{FILE % '`Large.bin`'}", 60)
        b.js('real.desktop.choose()')
        wait('also in its folder', lambda: names(one) == names(two), 120)

        server.kill()
        (one / 'Files/3.txt').write_text('changed on one')
        (two / 'Files/From two.txt').write_text('new on two')
        (two / 'Files/5.txt').unlink()
        a.until('without the server one says so', f"{foot}.includes('The server can’t be reached')", 60)
        time.sleep(3)
        check('nothing gets lost by that', len(names(one)) == 22 and len(names(two)) == 22)
        a.picture('away')
        server.start()
        wait('afterwards both have both', lambda: names(one) == names(two) and names(one).get('3.txt') == b'changed on one', 120)
        check('and every byte', len(names(one)) == 22 and names(two)['Large.bin'] == large and '5.txt' not in names(one))
        a.close()
        b.close()
        a = App(one)
        a.until('it knows its server the next time', f"{opened}&&/[1-9a-f]/.test(S.place.at)&&{foot}.includes('Everything is safe')", 60)
        a.close()
    finally:
        server.kill()


def main(at: pathlib.Path):
    files = at / 'Files'
    files.mkdir()
    (files / 'Before.txt').write_text('it was here before')
    a = App(at)
    a.picture('welcome')
    a.js("real.keys.look()")
    a.until('it opens', "S.ready&&!document.querySelector('dialog.start')")
    # Only the picture of the camera may be used, which here is one that WebKit draws
    a.js("(window.cam=Scan.camera({onfail:(words)=>{window.noCamera=words}}),document.body.append(cam),1)")
    a.until('the camera may be used', "!window.noCamera&&cam.classList.contains('scan-live')")
    for what in ('{audio:true}', '{audio:true,video:true}'):
        check(f'but not the microphone, with {what}', a.js(f"navigator.mediaDevices.getUserMedia({what}).then(()=>'given',e=>e.name)") == 'NotAllowedError')
    check('and it stops', a.js("(window.film=cam.querySelector('video').srcObject,cam.remove(),film.getTracks().every(t=>t.readyState==='ended'))"))
    a.js("addReal([new File(['from the page'],'Page.txt')])")
    a.until('a file is added', f"!!{FILE % '`Page.txt`'}")
    a.js("go('computers')")
    a.until('a folder is offered', "document.querySelector('#page').innerText.includes('Folder on this computer')")
    a.picture('computers')
    a.js('real.desktop.choose()')
    wait('what was on the page is in the folder', lambda: read(files / 'Page.txt') == 'from the page')
    a.until('and what was in the folder is on the page', f"!!{FILE % '`Before.txt`'}")
    a.until('the page says how it is going', "/2 files.*All of it is safe/.test(document.querySelector('#page').innerText)")
    a.until('the folder can’t be reported stolen', "![...document.querySelectorAll('#page button')].some(b=>b.textContent==='It was stolen')")
    a.picture('folder')
    (files / 'New.txt').write_text('written by some program')
    a.until('a new file in the folder shows', f"!!{FILE % '`New.txt`'}")
    check('its contents too', a.js(f"textIn(...(f=>[f,cur(f)])({FILE % '`New.txt`'}))") == 'written by some program')
    a.js(f"download({FILE % '`Page.txt`'})")
    wait('a download lands in the folder for them', lambda: read(at / 'home/Downloads/Page.txt') == 'from the page')
    a.js(f"download({FILE % '`Page.txt`'})")
    wait('a second one takes another name', lambda: read(at / 'home/Downloads/Page (1).txt') == 'from the page')
    # documents and spreadsheets, in the browser engine of the app
    a.js("newFile('doc')")
    a.until('a document opens', "!!document.querySelector('.viewer .docs-edit')")
    a.js("(document.querySelector('.docs-edit').focus(),1)")
    a.js("(document.querySelector('.docs-edit').dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',data:'Written in the app',bubbles:true,cancelable:true})),1)")
    a.until('what is written shows', "document.querySelector('.docs-edit').textContent.includes('Written in the app')")
    a.picture('app-doc')
    a.js("document.querySelector('dialog.viewer').leave()")
    a.until('it closes', "!document.querySelector('dialog.viewer')")
    wait('and it is in the folder', lambda: 'Written in the app' in (read(files / 'Untitled.aldoc') or ''))
    a.js("newFile('sheet')")
    a.until('a spreadsheet opens', "!!document.querySelector('.viewer .als canvas')")
    a.js("(document.querySelector('dialog.viewer').program.el.querySelector('.als').focus(),1)")
    a.picture('app-sheet')
    a.js("document.querySelector('dialog.viewer').leave()")
    a.until('it closes too', "!document.querySelector('dialog.viewer')")
    # your notes for a presentation are in a window of their own
    a.js("(newFile('deck'),1)")
    a.until('a presentation opens', "!!document.querySelector('dialog.viewer [data-do=show]')")
    a.js("((show)=>{Slides.show=(...o)=>window.theShow=show(...o)})(Slides.show),document.querySelector('dialog.viewer [data-do=show]').click(),1")
    a.until('it is shown', "!!window.theShow")
    a.js("(theShow.speak(),1)")
    a.until('the notes get a window', "!!theShow.other&&!theShow.other.closed&&Slides.apart===false")
    a.until('which asks first, as everybody sees this screen', "/screen that only you see/.test(theShow.other.document.body.innerText)")
    a.picture('notes')
    a.js("(theShow.speak(),1)")
    a.until('and it closes again', "!theShow.other")
    a.js("(theShow.close(),document.querySelector('dialog.viewer').leave(true),1)")
    a.until('the presentation closes', "!document.querySelector('dialog.viewer')")
    a.js(f"(change([[{FILE % '`Untitled.alslides`'},{{gone:true}}]],'deleted'),1)")
    a.js("real.nextKey(null)")
    a.until('the folder follows a new key', "S.generation===1&&real.desktop.folder.generation===1")
    a.js("go('files')")
    a.picture('files')
    # the app stops while something isn't saved yet
    a.js(f"(view({FILE % '`Untitled.aldoc`'}),Object.defineProperty(cur({FILE % '`Untitled.aldoc`'}),'size',{{value:6e6,configurable:true}}),1)")
    a.until('the document is open again', "!!document.querySelector('.viewer .docs-edit')")
    a.js("(document.querySelector('.docs-edit').focus(),document.querySelector('.docs-edit').dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',data:'Just before the crash. ',bubbles:true,cancelable:true})),1)")
    a.until('a draft is kept', "document.querySelector('.saves').textContent==='Draft kept on this computer'")
    time.sleep(1)
    check('it isn’t saved', 'before the crash' not in read(files / 'Untitled.aldoc'))
    stop_hard(at)
    a.p.wait(10)
    a = App(at)
    a.until('it opens after a crash', "S.ready&&!document.querySelector('dialog.start')")
    wait('and what was written is back', lambda: 'Just before the crash.' in (read(files / 'Untitled.aldoc') or ''))
    a.close()

    (files / 'Later.txt').write_text('while it was closed')
    a = App(at)
    a.until('it opens again without asking', "S.ready&&!document.querySelector('dialog.start')")
    a.until('what changed meanwhile shows', f"!!{FILE % '`Later.txt`'}")
    # Later, since what a test sends in counts as a click for a few seconds.
    a.js("(setTimeout(()=>location.href='https://example.org/',7000),1)")
    time.sleep(8)
    check('the window stays with its page', a.js('location.href') == 'allodial://drive/')
    check('and nothing else opens without a click', not any((at / 'home/.config').glob('[BGcm]*')))
    a.js('real.desktop.stop()')
    a.until('it stops', '!real.desktop.folder.at')
    check('and leaves the files alone', sorted(p.name for p in files.iterdir()) ==
          ['Before.txt', 'Later.txt', 'New.txt', 'Page.txt', 'Untitled.aldoc', 'Untitled.alsheet'], sorted(p.name for p in files.iterdir()))
    a.js('real.desktop.choose()')
    a.until('it can begin again', '!!real.desktop.folder.at&&real.desktop.folder.files===6')
    a.js('real.keys.leave()')
    a.until('forgetting asks again at the start', "document.querySelector('dialog.start h1')?.textContent==='Your files, and only yours'")
    wait('and the folder has no key any more', lambda: not (files / '.allodial-drive').exists())
    # Allodial Key, first when it isn't running
    a.js(FIRST)
    a.until('it says when Allodial Key isn’t there', "/can’t be reached/.test(document.querySelector('dialog.start').innerText)")
    a.picture('nokey')
    if 'ALLODIAL_KEY' in os.environ:
        key = subprocess.Popen([sys.executable, '-m', 'authority.app', '--software-seed', WORDS, '--port', str(PORT)],
                               cwd=os.environ['ALLODIAL_KEY'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'})
        try:
            wait('Allodial Key runs', lambda: socket.socket().connect_ex(('127.0.0.1', PORT)) == 0)
            a.js("[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Try again').click()")
            time.sleep(2)
            a.picture('key')
            press = "(webkit.messageHandlers.drive.postMessage(`inkey document.querySelector('form[action=\"/%s\"] button').click()`),1)"
            a.js(press % 'deny')
            a.until('it hears of a no', "/said no in Allodial Key/.test(document.querySelector('dialog.start').innerText)")
            a.js(BUTTON % 'Try again')
            time.sleep(2)
            a.js(press % 'approve')
            a.until('its key shows what it opens', "/Are these your files/.test(document.querySelector('dialog.start').innerText)")
            check('and nothing is written yet', a.js('!S.ready'))
            a.js(BUTTON % 'Yes, open them')
            a.until('its key opens the same files', f"S.how==='app'&&!!{FILE % '`Page.txt`'}")
            # The key was replaced above, and this Allodial Key still has the first one.
            a.until('and it asks for the newer key', "document.querySelector('dialog h2')?.textContent==='There is a new key'")
        finally:
            key.kill()
            key.wait()
        a.js("document.querySelector('dialog.box').shut()")
        long_answers(a)
    a.close()


# Answers like the app of Allodial Key, with 300 keys, which is the most there can be. FIRST is the one to encrypt with. The key
# that Drive has is among the others if OWN is given.
LONG = '''
import http.server, sys, urllib.parse
from authority import encryption as e
first, own = (bytes.fromhex(x) for x in sys.argv[2:4])
class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.path).query))
        keys = [(g, first if g == 299 else own if g == 0 and own else bytes([1, g % 256, g // 256]) + bytes(29)) for g in range(299, -1, -1)]
        url = q['return'] + '#allodial-key=' + e.seal(bytes.fromhex(q['to']), q['context'], keys).hex()
        body = f'<meta http-equiv="refresh" content="0;url={url}">{len(url)}'.encode()
        self.send_response(200); self.send_header('Content-Type', 'text/html'); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
http.server.HTTPServer(('127.0.0.1', int(sys.argv[1])), Page).serve_forever()
'''


def long_answers(a: App):
    says = "document.querySelector('dialog.box')?.innerText"
    for own in ('', ROOT_KEY.hex()):
        app = subprocess.Popen([sys.executable, '-c', LONG, str(PORT), 'ab' * 32, own], cwd=os.environ['ALLODIAL_KEY'],
                               env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'})
        try:
            wait('another program answers instead' if not own else 'and then one that has the key', lambda: socket.socket().connect_ex(('127.0.0.1', PORT)) == 0)
            if not own:
                a.js("(window.went=false,theNextKey(dialog(),null,()=>window.went=true),document.querySelector('dialog.box').showModal(),1)")
                a.js(BUTTON % 'Continue')
                a.until('300 keys without the one in use are not taken', f"/key you have now is missing/.test({says})")
                a.js(BUTTON % 'Ask for it')
                a.until('nor the second time', f"/doesn’t have your key/.test({says})")
                check('and nothing has moved', a.js('!window.went&&S.generation===0'))
            else:
                a.js(BUTTON % 'Try again')
                # Another computer went on above, and its key isn't one of these.
                a.until('300 keys with it arrive whole', f"/isn’t done yet|a key that isn’t here/.test({says})")
        finally:
            app.kill()
            app.wait()


if __name__ == '__main__':
    if 'INSIDE' not in os.environ:
        runs = [subprocess.Popen(['xvfb-run', '-a', '-s', '-screen 0 1240x820x24', sys.executable, __file__, *sys.argv[1:]],
                                 env={**os.environ, 'INSIDE': part}) for part in PARTS if part in os.environ.get('ONLY', part)]
        sys.exit(max([p.wait() for p in runs]))
    folder = pathlib.Path(tempfile.mkdtemp(prefix='allodial-app-'))
    try:
        {'app': main, 'key': own_key, 'new': new_key, 'server': two_computers, 'meet': meeting}[os.environ['INSIDE']](folder)
    except BaseException:
        print(*[p.read_text()[-1500:] for p in folder.rglob('log')], file=sys.stderr)
        raise
    finally:
        shutil.rmtree(folder, ignore_errors=True)
