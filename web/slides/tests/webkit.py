"""The same page in WebKitGTK, which the desktop app uses, on a screen nobody sees. It needs xvfb-run and the GTK bindings of Python.

  python3 webkit.py [PICTURES]"""
import functools, http.server, json, os, pathlib, shutil, subprocess, sys, tempfile, threading, time

HERE = pathlib.Path(__file__).resolve().parent
RULES = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-src blob:; font-src 'self'; worker-src 'self'; "
         "connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
if not os.environ.get('INSIDE'):
    base = pathlib.Path('/dev/shm/allodial-slides' if os.path.isdir('/dev/shm') else tempfile.gettempdir())
    base.mkdir(exist_ok=True)
    home = tempfile.mkdtemp(prefix='webkit-', dir=base)
    env = {k: v for k, v in os.environ.items() if not k.startswith(('XDG_', 'DBUS_', 'WAYLAND_'))}
    env |= {'INSIDE': '1', 'HOME': home, 'TMPDIR': home, 'GDK_BACKEND': 'x11', 'NO_AT_BRIDGE': '1', 'DBUS_SESSION_BUS_ADDRESS': 'disabled:', 'GIO_USE_VFS': 'local', 'GSETTINGS_BACKEND': 'memory'}
    try:
        sys.exit(subprocess.run(['xvfb-run', '-a', '-s', '-screen 0 2720x860x24', sys.executable, __file__, *sys.argv[1:]], env=env, timeout=120).returncode)
    finally:
        shutil.rmtree(home, ignore_errors=True)

import gi
gi.require_version('Gtk', '3.0')
gi.require_version('Gdk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gdk, Gtk, WebKit2

PICTURES = sys.argv[1:] and pathlib.Path(sys.argv[1]).resolve()
bad, lines = 0, []


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Content-Security-Policy', RULES)
        super().end_headers()

    def log_message(self, *a):
        pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 7712), functools.partial(Handler, directory=HERE.parent.parent))
threading.Thread(target=server.serve_forever, daemon=True).start()
window = Gtk.Window(type=Gtk.WindowType.POPUP)
window.set_default_size(1360, 860)
view = WebKit2.WebView()
view.get_settings().set_enable_write_console_messages_to_stdout(True)
window.add(view)
window.show_all()
view.load_uri('http://127.0.0.1:7712/slides/')


def turn(seconds):
    end = time.time() + seconds
    while time.time() < end:
        while Gtk.events_pending():
            Gtk.main_iteration()
        time.sleep(0.004)


def js(code):
    got = []

    def done(v, r):
        try:
            got.append(json.loads(v.evaluate_javascript_finish(r).to_string()))
        except Exception as e:
            got.append('failed: ' + str(e))
    view.evaluate_javascript(f'JSON.stringify((()=>{{const v=({code});return v===undefined?null:v}})())', -1, None, None, None, done)
    while not got:
        turn(0.01)
    return got[0]


def check(name, ok, more=''):
    global bad
    bad += not ok
    lines.append(f"{'ok  ' if ok else 'BAD '} {name}{'' if ok else ' ' + str(more)[:400]}")


def until(name, code, seconds=10):
    end = time.time() + seconds
    while (got := js(code)) is not True and time.time() < end:
        turn(0.05)
    check(name, got is True, got)


def mouse(kind, x, y, n=0):
    e = Gdk.Event.new(kind)
    if kind == Gdk.EventType.MOTION_NOTIFY:
        e.motion.state = Gdk.ModifierType.BUTTON1_MASK if n else 0
        p = e.motion
    else:
        p = e.button
        p.button = 1
        p.state = 0 if kind == Gdk.EventType.BUTTON_PRESS else Gdk.ModifierType.BUTTON1_MASK
    p.window, p.x, p.y, p.x_root, p.y_root, p.time = view.get_window(), x, y, x, y, int(time.time() * 1000) & 0xffffffff
    e.set_device(Gdk.Display.get_default().get_default_seat().get_pointer())
    view.event(e)
    turn(0.03)


def click(x, y):
    mouse(Gdk.EventType.MOTION_NOTIFY, x, y)
    mouse(Gdk.EventType.BUTTON_PRESS, x, y)
    mouse(Gdk.EventType.BUTTON_RELEASE, x, y)
    turn(0.1)


def key(value, state=0):
    for kind in (Gdk.EventType.KEY_PRESS, Gdk.EventType.KEY_RELEASE):
        e = Gdk.Event.new(kind)
        e.key.window, e.key.keyval, e.key.state, e.key.time = view.get_window(), value, state, int(time.time() * 1000) & 0xffffffff
        ok, keys = Gdk.Keymap.get_for_display(Gdk.Display.get_default()).get_entries_for_keyval(value)
        e.key.hardware_keycode = keys[0].keycode if ok and keys else 0
        e.set_device(Gdk.Display.get_default().get_default_seat().get_keyboard())
        view.event(e)
    turn(0.03)


def write(text):
    for c in text:
        key(Gdk.unicode_to_keyval(ord(c)))


def picture(name):
    if PICTURES:
        turn(0.3)
        subprocess.run(['import', '-window', 'root', PICTURES / f'webkit-{name}.png'], check=False)


def on(x, y):
    return js(f"(()=>{{const r=document.querySelector('.sl-page').getBoundingClientRect(),z=Slides.now().stage.z;return [r.left+{x}*z,r.top+{y}*z]}})()")


CTRL = Gdk.ModifierType.CONTROL_MASK
until('the page is open', "!!document.querySelector('.sl-slide .sl-o')&&!!Slides.now()?.deck")
turn(0.5)
picture('1')
js("void Slides.now().go(Slides.now().deck.slides[2].id)")
turn(0.2)
click(*on(150, 60))
turn(0.2)
check('a click writes in the title', js("!!Slides.now().writer"))
key(Gdk.KEY_End, CTRL)
write(' and more')
check('keys arrive', js("Slides.format.titleOf(Slides.now().slide)") == 'What goes where and more', js("Slides.format.titleOf(Slides.now().slide)"))
key(Gdk.KEY_BackSpace, CTRL)
check('a word is removed', js("Slides.format.titleOf(Slides.now().slide).trim()") == 'What goes where and', js("Slides.format.titleOf(Slides.now().slide)"))
for _ in range(3):
    key(Gdk.KEY_z, CTRL)
check('and undone', js("Slides.format.titleOf(Slides.now().slide)") == 'What goes where', js("Slides.format.titleOf(Slides.now().slide)"))
key(Gdk.KEY_Escape)
key(Gdk.KEY_Escape)
was, (x, y) = js("Slides.now().slide.objects[1].box[0]"), on(300, 180)
mouse(Gdk.EventType.MOTION_NOTIFY, x, y)
mouse(Gdk.EventType.BUTTON_PRESS, x, y)
for i in range(1, 9):
    mouse(Gdk.EventType.MOTION_NOTIFY, x + i * 6, y + i * 4, 1)
picture('2')
mouse(Gdk.EventType.BUTTON_RELEASE, x + 48, y + 32)
now = js("Slides.now().slide.objects[1].box[0]")
check('dragging moves it', now > was + 20, [was, now])
js("void document.querySelector('[data-do=theme]').click()")
picture('3')
js("void document.querySelector('.sl-side button[aria-label=Close]').click()")
js("void document.querySelector('[data-do=show]').click()")
until('it presents', "!!Slides.now().around.showing")
turn(0.6)
picture('4')
key(Gdk.KEY_Right)
turn(0.6)
check('a key brings the next step', js("Slides.now().around.showing.n") == 1, js("Slides.now().around.showing.n"))
key(Gdk.KEY_s)
turn(0.5)
check('without a second window it asks before the notes are beside the slide', js("!!document.querySelector('.sl-who')&&!document.querySelector('.sl-speaker')"))
picture('5')
key(Gdk.KEY_Escape)
turn(0.1)
check('and no is no', js("!!Slides.now().around.showing&&!document.querySelector('.sl-who,.sl-speaker')"))

# What the desktop app has to do for a second window: answer `create` with a view that belongs to this one, let its empty page through,
# show it when it is ready, take it away when it closes, and say in `Slides.apart` whether the two are on different monitors.
notes = []


def create(_, action):
    if action.get_request().get_uri() not in ('', 'about:blank', None):
        return None
    child, w = WebKit2.WebView.new_with_related_view(view), Gtk.Window()
    w.set_default_size(700, 500)
    w.add(child)
    child.connect('ready-to-show', lambda *_: (w.show_all(), w.move(*notes[2])))
    child.connect('close', lambda *_: (w.destroy(), notes.clear()))
    notes[:] = [w, child, (1400, 60)]
    return child


def monitor(w):
    """The screen is as wide as two monitors, and each half stands for one."""
    return w.get_window().get_origin()[1] // 1360


view.connect('create', create)
key(Gdk.KEY_s)
turn(1)
there = "Slides.now().around.showing.other?.document.body.innerText||''"
check('with one the notes have a window', len(notes) == 3 and js('!!Slides.now().around.showing.other'))
check('which shows none until it is known where it is', 'your private screen' in js(there), js(there))
say = lambda: js(f"void (Slides.apart={'true' if monitor(notes[0]) != monitor(window) else 'false'})")
say()
turn(0.6)
picture('6')
check('on another monitor they are there', monitor(notes[0]) != monitor(window) and 'your private screen' not in js(there) and '0:0' in js(there), [monitor(notes[0]), monitor(window), js(there)])
notes[0].move(100, 100)
turn(0.4)
say()
turn(0.6)
check('and beside the slide they are not', monitor(notes[0]) == monitor(window) and 'your private screen' in js(there), [monitor(notes[0]), monitor(window), js(there)])
key(Gdk.KEY_s)
turn(0.4)
check('the page closes the window', not notes and js('!Slides.now().around.showing.view'))
key(Gdk.KEY_Escape)
turn(0.3)
check('and it ends', js("!Slides.now().around.showing"))
check('it knows which typefaces are here', js("['No Such Sans','No Such Serif','Arial'].map(Slides.themes.standIn).join()").startswith('Inter,') and js("Slides.themes.standIn('Arial')") is None, js("['No Such Sans','No Such Serif','Arial'].map(Slides.themes.standIn)"))
js("void (window.out=null,Slides.exports.pptx(Slides.format.write(Slides.now().deck),'x').then(async b=>{const a=await Slides.imports.pptx(new Uint8Array(await b.arrayBuffer()),'x');out=Slides.format.read(a).slides.length},e=>{out=String(e)}))")
until('PowerPoint goes out and comes back', "window.out===6||window.out", 15)
print(f'== webkit: {bad} bad', *lines, sep='\n')
sys.stdout.flush()
os._exit(1 if bad else 0)
