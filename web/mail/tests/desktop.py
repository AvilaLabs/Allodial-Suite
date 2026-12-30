"""Mail in the desktop app, which has an address scheme and an engine for pages of its own. Needs a screen, for which xvfb-run is enough, and
    cargo build -p allodial-drive-app --features tried
"""
import json, pathlib, shutil, subprocess, sys, tempfile, time
HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / 'desktop')); sys.dont_write_bytecode = True
import importlib.util
spec = importlib.util.spec_from_file_location('app', HERE.parents[2] / 'desktop/try.py'); T = importlib.util.module_from_spec(spec); spec.loader.exec_module(T)
SERVE = "import {Provider} from './provider.mjs';import {fill,mail} from './sample.mjs';const p=await new Provider('gmail').start(7981,7982);fill(p);console.log('on');process.stdin.on('data',()=>p.put(mail({subject:'Just now'})));setInterval(()=>console.log(JSON.stringify({sent:p.sent.length,star:p.folder('[Gmail]/All Mail').mails.filter(m=>m.flags.has('\\\\Flagged')).length})),300)"
ACCOUNT = dict(mail='ana@example.org', name='Ana Prado', user='ana@example.org', imap=dict(host='localhost', port=7981), smtp=dict(host='localhost', port=7982), added=1); ACCOUNT['pass'] = 'abcd efgh ijkl mnop'
APP, bad = 'Mail.drive.shown.open.app', 0
at = pathlib.Path(tempfile.mkdtemp(prefix='app-', dir='/dev/shm/allodial-mail')); node = subprocess.Popen(['node', '--input-type=module', '-e', SERVE], cwd=HERE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True); a = None
def until(name, what, s=20):
    global bad
    end = time.time() + s; v = None
    while time.time() < end:
        try: v = what() if callable(what) else a.js(what)
        except Exception: v = None
        if v: break
        time.sleep(.1)
    bad += not v; print('ok  ' if v else 'BAD ', name, '' if v else v, flush=True)
    if not v: sys.exit(1)
def provider():
    return json.loads(node.stdout.readline())
try:
    node.stdout.readline(); a = T.App(at, ring=False)
    with T.Key('me'):
        a.js(T.FIRST); a.until('it asks whose key that is', "/Did your own Allodial Key answer/.test(document.querySelector('dialog.start')?.innerText)")
        a.js(T.BUTTON % 'Yes, it’s mine'); until('Drive is open', "S.ready===true")
    a.js("void loaded('mail').then(()=>Mail.drive.show())||1"); until('Mail is open', f"typeof Mail==='object'&&!!Mail.drive.shown&&{APP}.box.ready")
    a.js(f"{APP}.box.keep('accounts','a:a1',{json.dumps(ACCOUNT)})||1")
    until('all mail is there', f"{APP}.box.mails.size===46"); until('and stored', f"!{APP}.unsaved")
    a.js(f"void {APP}.enter({APP}.items.find(x=>[...x.th.mails].some(m=>m.about.s==='Quince jam')))||1")
    until('a mail with its picture', "(()=>{const f=document.querySelector('.almail-pane iframe');return !!f&&f.contentDocument.body.innerText.includes('second jar')&&f.contentDocument.querySelector('img').naturalWidth>0})()")
    a.js(f"{APP}.star({APP}.items.find(x=>[...x.th.mails].some(m=>m.about.s==='Quince jam')))||1"); until('a star reaches the provider', lambda: provider()['star'] == 1)
    node.stdin.write('x\n'); node.stdin.flush(); until('new mail comes by itself', f"[...{APP}.box.mails.values()].some(m=>m.about.s==='Just now')")
    a.js(f"({APP}.box.keep('accounts','s:undo',1),{APP}.post({{acct:'a1',to:[['bo@example.com']],subject:'From the app',text:'Hello',html:'<div>Hello</div>',files:[]}},'Sending'),1)"); until('sending', lambda: provider()['sent'] == 1)
    a.js("setInterval(()=>{const p=document.querySelector('.almail-paper')?.contentDocument.querySelector('section')?.shadowRoot;if(p)window.paper=p.textContent},50)")
    a.js(f"void {APP}.print([...{APP}.box.mails.values()].filter(m=>m.about.s==='Quince jam'))||1")
    until('a mail goes onto paper', "(window.paper||'').includes('second jar')")
finally:
    if a:
        try: a.p.kill()
        except Exception: pass
    node.kill(); shutil.rmtree(at, ignore_errors=True)
print(f'{bad} bad'); sys.exit(bad > 0)
