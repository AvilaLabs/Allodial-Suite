"""Tries the desktop app on a screen that nobody sees. It needs xvfb-run.

  cargo build -p allodial-drive-app --features tried && python3 desktop/try.py [PICTURES]

With ALLODIAL_KEY=folder, the `host` folder of Allodial Key's repository, it also opens Drive with that app, which then has
the test words. It never asks the app that may be running on this computer."""

import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
PROGRAM = pathlib.Path(os.environ.get('CARGO_TARGET_DIR', ROOT / 'target')) / 'debug/allodial-drive-app'
PICTURES = sys.argv[1:] and pathlib.Path(sys.argv[1]).resolve()
PORT = 47119
FILE = "[...S.files.values()].find(f=>cur(f)?.name===%s)"


class App:
    def __init__(self, at: pathlib.Path):
        self.at, home = at, at / 'home'
        (home / '.config').mkdir(parents=True, exist_ok=True)
        (home / 'Downloads').mkdir(exist_ok=True)
        (home / '.config/user-dirs.dirs').write_text('XDG_DOWNLOAD_DIR="$HOME/Downloads"\n')
        env = {k: v for k, v in os.environ.items() if not k.startswith(('XDG_', 'DBUS_', 'WAYLAND_'))}
        env |= {'HOME': str(home), 'GDK_BACKEND': 'x11', 'NO_AT_BRIDGE': '1', 'CHOOSE': str(at / 'Files'), 'KEY_PORT': str(PORT)}
        self.p = subprocess.Popen([PROGRAM, at / 'data'], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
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


def read(p: pathlib.Path):
    return p.read_text() if p.exists() else None


def main(at: pathlib.Path):
    files = at / 'Files'
    files.mkdir()
    (files / 'Before.txt').write_text('it was here before')
    a = App(at)
    a.picture('welcome')
    a.js("real.keys.look()")
    a.until('it opens', "S.ready&&!document.querySelector('dialog.start')")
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
    a.js("real.nextKey(null)")
    a.until('the folder follows a new key', "S.generation===1&&real.desktop.folder.generation===1")
    a.js("go('files')")
    a.picture('files')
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
    a.js("[...document.querySelectorAll('dialog button')].find(b=>b.textContent.startsWith('Use Allodial Key')).click()")
    a.until('it says when Allodial Key isn’t there', "/can’t be reached/.test(document.querySelector('dialog.start').innerText)")
    a.picture('nokey')
    if 'ALLODIAL_KEY' in os.environ:
        words = 'abandon ' * 11 + 'about'
        key = subprocess.Popen([sys.executable, '-m', 'authority.app', '--software-seed', words, '--port', str(PORT)],
                               cwd=os.environ['ALLODIAL_KEY'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            wait('Allodial Key runs', lambda: socket.socket().connect_ex(('127.0.0.1', PORT)) == 0)
            a.js("[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Try again').click()")
            time.sleep(2)
            a.picture('key')
            a.js("(webkit.messageHandlers.drive.postMessage(`inkey document.querySelector('form[action=\"/approve\"] button').click()`),1)")
            a.until('its key opens the same files', f"S.how==='app'&&!!{FILE % '`Page.txt`'}")
            # The key was replaced above, and this Allodial Key still has the first one.
            a.until('and it asks for the newer key', "document.querySelector('dialog h2')?.textContent==='There is a new key'")
        finally:
            key.kill()
    a.close()


if __name__ == '__main__':
    if 'INSIDE' not in os.environ:
        sys.exit(subprocess.call(['xvfb-run', '-a', '-s', '-screen 0 1240x820x24', sys.executable, __file__, *sys.argv[1:]],
                                 env={**os.environ, 'INSIDE': '1'}))
    folder = pathlib.Path(tempfile.mkdtemp(prefix='allodial-app-'))
    try:
        main(folder)
    except BaseException:
        print((folder / 'log').read_text()[-1500:], file=sys.stderr)
        raise
    finally:
        shutil.rmtree(folder, ignore_errors=True)
