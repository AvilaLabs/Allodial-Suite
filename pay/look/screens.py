#!/usr/bin/env python3
"""Draws the screens for payments as pictures, without a phone and without a window.

    python3 screens.py [browser]

The page it draws has nothing in it but this file and the font of the app, so the browser runs without its sandbox.

The colors and sizes are those of the app (messages/phone/res/values/colors.xml and Look.java). The people and amounts are made up.
"""
import html, pathlib, re, shutil, subprocess, sys, tempfile

HERE = pathlib.Path(__file__).resolve().parent
RES = HERE.parent.parent / "messages/phone/res"
BROWSER = sys.argv[1] if len(sys.argv) > 1 else next(b for b in ("brave-browser", "chromium", "google-chrome") if shutil.which(b))

CSS = """
@font-face { font-family: Inter; src: url(%s); font-weight: 100 900 }
.light { --main:#fff; --side:#f9f9f9; --sheet:#fff; --on:#ececec; --ink:#0d0d0d; --mid:#5d5d5d; --dim:#737373; --line:#e2e2e2; --red:#c0271a; --accent:#11604f; --on-accent:#fff; --shade:rgba(0,0,0,.32) }
.dark { --main:#171717; --side:#0d0d0d; --sheet:#212121; --on:#262626; --ink:#ececec; --mid:#b4b4b4; --dim:#8f8f8f; --line:#333; --red:#ff8a7d; --accent:#63c2a8; --on-accent:#0d0d0d; --shade:rgba(0,0,0,.55) }
* { box-sizing: border-box; margin: 0 }
body { font: 400 16px/1.3 Inter; width: 824px; height: 820px; background: #d9dbda; display: flex; gap: 32px; padding: 30px; font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased }
.phone { width: 366px; height: 760px; border-radius: 34px; overflow: hidden; background: var(--main); color: var(--ink); position: relative; display: flex; flex-direction: column }
.status { height: 34px; padding: 11px 22px 0; font-size: 13px; font-weight: 550; display: flex; justify-content: space-between; flex: none }
.bar { height: 58px; display: flex; align-items: center; gap: 10px; padding: 0 12px 0 8px; flex: none }
.bar b { font-weight: 550; font-size: 17px; flex: 1 }
.face { width: 34px; height: 34px; border-radius: 50%%; background: var(--on); color: var(--mid); display: grid; place-items: center; font-weight: 550; font-size: 14px }
svg { width: 24px; height: 24px; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; fill: none; flex: none }
.talk { flex: 1; padding: 6px 14px 10px; display: flex; flex-direction: column; justify-content: flex-end; gap: 10px; overflow: hidden }
.said { max-width: 76%%; padding: 9px 14px; border-radius: 20px; background: var(--on); font-size: 16px; align-self: flex-start }
.me { align-self: flex-end; background: var(--accent); color: var(--on-accent) }
.card { width: 268px; border: 1px solid var(--line); background: var(--side); border-radius: 22px; padding: 14px 16px 13px; align-self: flex-start }
.card.mine { align-self: flex-end }
.card .top { font-size: 14px; color: var(--mid) }
.card .sum { font-size: 27px; font-weight: 420; letter-spacing: -.02em; margin: 1px 0 0 }
.card .sum small, .unit { font-size: .55em; color: var(--mid); letter-spacing: 0; font-weight: 450 }
.card .note { font-size: 15px; margin-top: 2px }
.card .how { font-size: 14px; margin-top: 9px; display: flex; gap: 7px; align-items: flex-start; color: var(--mid) }
.card .how svg { width: 17px; height: 17px; margin-top: .5px }
.card .how.good { color: var(--accent); font-weight: 550 }
.card .how.bad { color: var(--red) }
.row { display: flex; gap: 8px; margin-top: 12px }
.pill { flex: 1; min-height: 44px; border-radius: 25px; display: grid; place-items: center; font-weight: 550; font-size: 15px; background: var(--on); padding: 0 6px; white-space: nowrap }
.pill.full { background: var(--accent); color: var(--on-accent) }
.pill.big { min-height: 50px; font-size: 16px }
.gone .sum { color: var(--dim) }
.gone .sum s { text-decoration-thickness: 1.5px }
.write { display: flex; align-items: center; padding: 5px 10px 16px 6px; color: var(--mid); flex: none }
.write i { width: 40px; display: grid; place-items: center }
.field { flex: 1; height: 46px; border: 1px solid var(--line); border-radius: 23px; color: var(--dim); padding: 0 16px; display: flex; align-items: center; justify-content: space-between; margin-left: 4px }
.over { position: absolute; inset: 0; background: var(--shade) }
.sheet { position: absolute; left: 0; right: 0; bottom: 0; background: var(--sheet); border-radius: 26px 26px 0 0; padding: 10px 20px 22px }
.grip { width: 36px; height: 4px; border-radius: 2px; background: var(--line); margin: 0 auto 14px }
.amount { text-align: center; font-size: 52px; font-weight: 320; letter-spacing: -.035em; line-height: 1.1 }
.amount .unit { font-size: 20px; margin-left: 6px }
.under { text-align: center; color: var(--dim); font-size: 14px; margin-top: 4px }
.input { height: 46px; border-radius: 23px; border: 1px solid var(--line); padding: 0 17px; display: flex; align-items: center; margin-top: 16px }
.keys { display: grid; grid-template-columns: repeat(3, 1fr); margin: 8px 0 10px; font-size: 25px; font-weight: 380; text-align: center }
.keys span { height: 54px; display: grid; place-items: center }
.lines { margin-top: 16px; font-size: 15px }
.lines div { display: flex; justify-content: space-between; padding: 9px 0; color: var(--mid) }
.lines div b { font-weight: 450; color: var(--ink) }
.lines .sumline { border-top: 1px solid var(--line); color: var(--ink) }
.lines .sumline b { font-weight: 600 }
.finger { width: 62px; height: 62px; border-radius: 50%%; background: var(--accent); color: var(--on-accent); display: grid; place-items: center; margin: 16px auto 8px }
.finger svg { width: 34px; height: 34px; stroke-width: 1.5 }
.page { flex: 1; padding: 4px 20px 0; overflow: hidden }
.have { font-size: 46px; font-weight: 320; letter-spacing: -.035em; margin-top: 10px }
.have .unit { font-size: 19px; margin-left: 5px }
.item { display: flex; gap: 12px; align-items: center; padding: 11px 0; font-size: 16px }
.item p { flex: 1; min-width: 0 }
.item small { display: block; color: var(--dim); font-size: 13.5px }
.item span { text-align: right }
.head { font-size: 14px; color: var(--dim); font-weight: 550; margin: 20px 0 2px }
.tip { border-radius: 18px; background: var(--side); border: 1px solid var(--line); padding: 13px 15px; font-size: 14.5px; color: var(--mid); margin-top: 16px }
.tip b { color: var(--ink); font-weight: 550 }
"""


def icon(name):
    text = (RES / f"drawable/i_{name}.xml").read_text()
    return "<svg viewBox='0 0 24 24'>" + "".join(f"<path d='{d}'/>" for d in re.findall(r'pathData="([^"]+)"', text)) + "</svg>"


# Two signs that the app doesn't have yet, drawn like the others.
COIN = ("<svg viewBox='0 0 24 24'><path d='M8.2,6 H13.2 A2.9,2.9 0 0 1 13.2,11.8 H8.2 Z M8.2,11.8 H14 A3.1,3.1 0 0 1 14,18 H8.2 Z M10.2,3.8 V6 M13,3.8 V6 M10.2,18 V20.2 M13,18 V20.2 M6.4,6 H8.2 M6.4,18 H8.2'/></svg>")
FINGER = ("<svg viewBox='0 0 24 24'><path d='M6.2,7.2 A7.4,7.4 0 0 1 19.4,12 C19.4,14 19.2,15.6 18.8,17.2 M4.8,14.6 C4.7,13.6 4.6,12.8 4.6,12 A7.4,7.4 0 0 1 4.9,9.9 "
          "M8,19 C7.6,17 7.6,14.4 7.6,12 A4.4,4.4 0 0 1 16.4,12 C16.4,15 16,17.6 15.2,20 M12,11.6 C12,15 11.9,17.6 11.2,20.4'/></svg>")


def card(top, amount, how, note="", mine=False, kind="", sign="clock", buttons="", more=""):
    return (f"<div class='card {'mine' if mine else ''} {more}'><div class=top>{top}</div><div class=sum><{'s' if more else 'span'}>{amount}</{'s' if more else 'span'}> <small>sats</small></div>"
            + (f"<div class=note>{note}</div>" if note else "")
            + (f"<div class='how {kind}'>{icon(sign)}<span>{how}</span></div>" if how else "")
            + (f"<div class=row>{buttons}</div>" if buttons else "") + "</div>")


def pill(text, kind=""):
    return f"<div class='pill {kind}'>{text}</div>"


def status():
    return "<div class=status><span>9:41</span><span>82%</span></div>"


def conversation(name, inside, over=""):
    return (status() + f"<div class=bar>{icon('back')}<span class=face>{name[0]}</span><b>{name}</b>{icon('video')}{icon('more')}</div>"
            f"<div class=talk>{inside}</div><div class=write><i>{icon('camera')}</i><i>{icon('plus')}</i><i style='color:var(--accent)'>{COIN}</i>"
            f"<div class=field>Message{icon('mic')}</div></div>" + (f"<div class=over></div><div class=sheet><div class=grip></div>{over}</div>" if over else ""))


def says(text, me=False):
    return f"<div class='said {'me' if me else ''}'>{text}</div>"


CHAT = says("I got the tickets for Friday") + says("Great, what do I owe you?", True) + says("21,000 sats")
KEYS = "<div class=keys>" + "".join(f"<span>{k}</span>" for k in "123456789") + f"<span></span><span>0</span><span style='color:var(--mid)'>{icon('erase')}</span></div>"


def item(face, name, how, amount):
    return f"<div class=item><span class=face style='text-align:center'>{face}</span><p>{name}<small>{how}</small></p><span>{amount}</span></div>"


SCREENS = {
    "1-amount": conversation("Ben", CHAT, "<div class=under style='margin:0 0 6px;color:var(--mid)'>To Ben</div><div class=amount>21,000<span class=unit>sats</span></div><div class=under>₿0.00021 · the fee is about 310 sats</div>"
        "<div class=input>Tickets</div>" + KEYS + "<div class=row style='margin:0'>" + pill("Ask", "big") + pill("Pay", "big full") + "</div>"),
    "2-confirm": conversation("Ben", CHAT, "<div class=amount>21,000<span class=unit>sats</span></div><div class=under>to Ben · Tickets</div>"
        "<div class=lines><div>Ben gets<b>21,000 sats</b></div><div>Fee for the miners<b>308 sats</b></div><div class=sumline>Together<b>21,308 sats</b></div></div>"
        f"<div class=finger>{FINGER}</div><div class=under style='color:var(--mid)'>Touch the sensor to pay</div>"),
    "3-payments": conversation("Ben",
        card("Ben paid you", "8,500", "Settled", "Pizza", kind="good", sign="checks")
        + card("You paid", "21,000", "In a block, 1 of 3", "Tickets", True, "good", "check")
        + card("Ben paid you", "14,000", "On its way. Ben could still take it back until it is in a block.", "Books")
        + says("Thanks!", True)
        + card("Ben asks for", "6,200", "", "Lunch", buttons=pill("Decline") + pill("Pay", "full"), sign="clock")),
    "4-trouble": conversation("Ben",
        card("You paid", "9,000", "Taken back. The money is yours again.", "", True, "", "undo", more="gone")
        + card("You want to pay", "5,000", "Waits until Ben has switched payments on. Nothing is signed yet.", "Coffee", True, buttons=pill("Cancel"))
        + card("You paid", "12,000", "Stuck for an hour. Others pay higher fees now.", "Train", True, "bad", "info",
               pill("Take it back") + pill("Raise the fee", "full"))),
    "5-high-fee": conversation("Ben", CHAT, "<div class=amount>900<span class=unit>sats</span></div><div class=under>to Ben · Gum</div>"
        "<div class=lines><div>Ben gets<b>900 sats</b></div><div>Fee for the miners<b style='color:var(--red)'>1,386 sats</b></div><div class=sumline>Together<b>2,286 sats</b></div></div>"
        "<div class=tip><b>The fee is higher than the amount.</b> Many people want to get into a block now. It costs the same for a larger amount, so you could pay several things at once later.</div>"
        "<div class=row style='margin-top:18px'>" + pill("Pay anyway", "big") + pill("Not now", "big full") + "</div>"),
    "6-wallet": status() + f"<div class=bar>{icon('back')}<b>Payments</b>{icon('more')}</div><div class=page>"
        "<div class=have>243,692<span class=unit>sats</span></div><div class=under style='text-align:left'>14,000 more on their way</div>"
        "<div class=row style='margin-top:18px'>" + pill("Add", "big") + pill("Take out", "big") + "</div>"
        "<div class=tip><b>43,692 sats more than you wanted to carry.</b> This phone is for spending. Savings belong somewhere safer.</div>"
        "<div class=head>Waiting for you</div>" + item("B", "Ben asks for 6,200", "Lunch", "<b class='pill full' style='min-height:36px;padding:0 18px'>Pay</b>")
        + "<div class=head>Payments</div>" + item("B", "Ben", "Books · on its way", "+14,000") + item("B", "Ben", "Tickets · in a block", "−21,308")
        + item("B", "Ben", "Pizza · settled", "+8,500") + item("C", "Cleo", "Settled", "−40,308") + "</div>",
}


def main():
    font = (RES / "font/inter.ttf").as_uri()
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t)
        for name, body in SCREENS.items():
            page = t / "page.html"
            phones = "".join(f"<div class='phone {mode}'>{body}</div>" for mode in ("light", "dark"))
            page.write_text(f"<!doctype html><meta charset=utf-8><title>{html.escape(name)}</title><style>{CSS % font}</style>{phones}")
            subprocess.run([BROWSER, "--headless", "--no-sandbox", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files", f"--user-data-dir={t}/browser",
                            "--force-device-scale-factor=2", "--window-size=824,820", f"--screenshot={HERE / (name + '.png')}", page.as_uri()],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
            print(name)


main()
