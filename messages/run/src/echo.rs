//! Somebody who answers each call and sends back what comes: every picture as it is, without decoding it, and the voice. A phone that calls sees
//! itself, after both ways and with everything that a call has, apart from the codecs of another device. It takes next to no processor time, so
//! what the phone shows then is up to the phone and the network, and not to a busy computer at the other end.
//!
//! It says what it got at the end, so that both ways can be told apart.

use crate::app::App;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// 20 ms of sound that nobody hears. The ear wants something for each frame, or it takes it as lost.
const NOTHING: usize = 960 * 2;
/// For a frame that didn't come: silence, as Opus writes it.
const SILENCE: [u8; 3] = [0xf8, 0xff, 0xfe];

/// Where each picture is written down (`suite_calls::log`), if somebody asked for it.
static LOG: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Writes down what happens to each picture and each packet. Nothing if there is no path.
pub fn log(path: Option<&str>) -> Result<(), String> {
    let path = path.map(PathBuf::from);
    if let Some(p) = &path {
        std::fs::OpenOptions::new().append(true).create(true).open(p).map_err(|e| e.to_string())?;
    }
    *LOG.lock().unwrap_or_else(|e| e.into_inner()) = path;
    Ok(())
}

/// What has happened since the last time, with the time of day in front, by which two of these are laid side by side.
fn write_down(app: &App) {
    let path = LOG.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let Some(path) = path else { return };
    let (Ok(b), Ok(n)) = (run(app, &[b"call-log", b"2"]), run(app, &[b"call-numbers"])) else { return };
    let day = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_micros());
    if let Ok(mut f) = std::fs::OpenOptions::new().append(true).open(path) {
        let _ = f.write_all(&[format!("d {day}\n").as_bytes(), &b, b"t ", &n, b"\n"].concat());
    }
}

/// What it said after the last calls.
static SAID: Mutex<Vec<String>> = Mutex::new(vec![]);

pub fn said() -> Vec<String> {
    SAID.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[derive(Default)]
struct Got {
    pictures: u32,
    whole: u32,
    bytes: u64,
    first: Option<Instant>,
    last: Option<Instant>,
    longest: u128,
    over_100: u32,
    over_250: u32,
    codec: u8,
    /// How often a new beginning had to be asked for, as the phone couldn't go on.
    asked: u32,
}

impl Got {
    fn picture(&mut self, codec: u8, whole: bool, len: usize) {
        let now = Instant::now();
        if let Some(l) = self.last.replace(now) {
            let gap = (now - l).as_millis();
            self.longest = self.longest.max(gap);
            self.over_100 += u32::from(gap > 100);
            self.over_250 += u32::from(gap > 250);
        }
        self.first.get_or_insert(now);
        self.pictures += 1;
        self.whole += u32::from(whole);
        self.bytes += len as u64;
        self.codec = codec;
    }

    fn line(&self) -> String {
        let s = match (self.first, self.last) {
            (Some(a), Some(b)) if b > a => (b - a).as_secs_f64(),
            _ => return "echo: no pictures came".into(),
        };
        format!(
            "echo: {s:.0} s, codec {}, {:.1} pictures/s came whole, {:.0} kbit/s, longest gap {} ms, {} over 100 ms, {} over 250 ms, {} whole ones, {} asked for",
            ["none", "H.264", "HEVC", "AV1"].get(usize::from(self.codec)).unwrap_or(&"unknown"),
            f64::from(self.pictures - 1) / s,
            self.bytes as f64 * 8.0 / s / 1000.0,
            self.longest,
            self.over_100,
            self.over_250,
            self.whole,
            self.asked,
        )
    }
}

fn run(app: &App, a: &[&[u8]]) -> Result<Vec<u8>, String> {
    app.call(&a.iter().map(|p| p.to_vec()).collect::<Vec<_>>())
}

/// What stands behind a name in a state, up to the next comma.
fn part<'a>(state: &'a str, name: &str) -> &'a str {
    let from = state.find(&format!("\"{name}\":")).map_or(state.len(), |i| i + name.len() + 3);
    state[from..].split([',', '}']).next().unwrap_or_default().trim_matches('"')
}

/// `voice` sends the voice back too. Without headphones the phone would hear itself. `codecs` are the numbers of those that it says it has.
pub fn open(app: Arc<App>, voice: bool, codecs: &[u8]) -> Result<(), String> {
    let can: Vec<u8> =
        codecs.iter().flat_map(|c| [&[*c][..], &1080u16.to_be_bytes(), &1080u16.to_be_bytes()].concat()).collect();
    run(&app, &[b"call-can", &can])?;
    std::thread::spawn(move || {
        let mut version = 0;
        let mut going: Option<Arc<AtomicBool>> = None;
        let mut turned = String::new();
        loop {
            let Ok(s) = run(&app, &[b"call-state", format!("{version}").as_bytes(), b"25000"]) else {
                std::thread::sleep(Duration::from_secs(1));
                continue;
            };
            let s = String::from_utf8_lossy(&s).into_owned();
            version = part(&s, "version").parse().unwrap_or(0);
            match part(&s, "state") {
                "incoming" => {
                    let _ = run(&app, &[b"call-rings"]);
                    std::thread::sleep(Duration::from_millis(1000));
                    let _ = run(&app, &[b"call-mute", if voice { b"0" } else { b"1" }]);
                    let _ = run(&app, &[b"call-answer"]);
                }
                "talking" => {
                    // As the phone holds it, so it gets its picture back.
                    let turn = format!("{} {}", u8::from(part(&s, "their_picture") == "true"), part(&s, "their_turn"));
                    if turned != turn {
                        let (on, way) = turn.split_once(' ').unwrap_or_default();
                        let _ = run(&app, &[b"call-picture", on.as_bytes(), way.as_bytes()]);
                        turned = turn;
                    }
                    if going.is_none() {
                        let on = Arc::new(AtomicBool::new(true));
                        going = Some(on.clone());
                        begin(&app, on, voice);
                    }
                }
                "over" => {
                    if let Some(g) = going.take() {
                        g.store(false, SeqCst);
                    }
                    turned.clear();
                    let _ = run(&app, &[b"call-seen"]);
                    std::thread::sleep(Duration::from_millis(200));
                }
                _ => {}
            }
        }
    });
    Ok(())
}

fn begin(app: &Arc<App>, on: Arc<AtomicBool>, voice: bool) {
    let got = Arc::new(Mutex::new(Got::default()));
    let (a, o) = (app.clone(), on.clone());
    let _ = std::thread::Builder::new().name("echo-log".into()).spawn(move || {
        while o.load(SeqCst) {
            write_down(&a);
            std::thread::sleep(Duration::from_secs(1));
        }
    });
    let (a, o) = (app.clone(), on.clone());
    let _ = std::thread::Builder::new().name("echo-voice".into()).spawn(move || hear(&a, &o, voice));
    let a = app.clone();
    let _ = std::thread::Builder::new().name("echo-pictures".into()).spawn(move || {
        look(&a, &on, &got);
        let line = got.lock().unwrap_or_else(|e| e.into_inner()).line();
        println!("{line}");
        let mut all = SAID.lock().unwrap_or_else(|e| e.into_inner());
        all.push(line);
        if all.len() > 20 {
            all.remove(0);
        }
    });
}

/// Takes the voice as a speaker would, 10 ms at a time, and says each frame again.
fn hear(app: &App, on: &AtomicBool, voice: bool) {
    let begun = Instant::now();
    let (mut played, mut said, mut open) = (0u32, 0u32, 0usize);
    while on.load(SeqCst) {
        let due = (begun.elapsed().as_millis() / 10) as u32;
        let count = due.saturating_sub(played).min(30).to_string();
        let sound = vec![0; NOTHING];
        let mut args: Vec<&[u8]> = vec![b"call-ear", b"0", count.as_bytes(), b"0"];
        args.extend((0..open).map(|_| &sound[..]));
        let Ok(r) = run(app, &args) else { return };
        let ticks = usize::from(r.first().copied().unwrap_or(0));
        played += ticks as u32;
        let mut at = 1 + ticks * NOTHING / 2;
        open = 0;
        let half = played / 2;
        while at < r.len() {
            let end = (at + 1 + usize::from(r[at])).min(r.len());
            // The ear shortens and stretches, and what is said has to stay one frame each 20 ms.
            if voice && said <= half + 3 {
                let _ = run(app, &[b"call-say", &r[at + 1..end], b"0"]);
                said += 1;
            }
            at = end;
            open += 1;
        }
        while voice && said + 3 < half {
            let _ = run(app, &[b"call-say", &SILENCE, b"0"]);
            said += 1;
        }
        if open == 0 {
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

/// Every picture goes back when it would have been shown here, so that it fits to the voice.
fn look(app: &App, on: &AtomicBool, got: &Mutex<Got>) {
    let mut asked = Instant::now();
    let mut first = true;
    // Since when none could go out.
    let mut stuck: Option<Instant> = None;
    while on.load(SeqCst) {
        let Ok(b) = run(app, &[b"call-look", b"200", b"0"]) else { return };
        if b.len() < 12 {
            continue;
        }
        let whole = b[1] == 1;
        {
            let mut g = got.lock().unwrap_or_else(|e| e.into_inner());
            g.picture(b[2], whole, b.len() - 11);
        }
        std::thread::sleep(Duration::from_micros(u32::from_be_bytes([b[3], b[4], b[5], b[6]]).into()));
        let codec = b[2].to_string();
        // Before the first word nothing can go out, and the first picture is the one that all others need.
        for _ in 0..100 {
            if first && run(app, &[b"call-order"]).is_ok_and(|o| o.first() != Some(&1)) && on.load(SeqCst) {
                std::thread::sleep(Duration::from_millis(5));
            }
        }
        first = false;
        let number = u32::from_be_bytes([b[7], b[8], b[9], b[10]]).to_string();
        let _ = run(app, &[b"call-mark", number.as_bytes()]);
        let Ok(o) = run(app, &[b"call-paint", codec.as_bytes(), if whole { b"1" } else { b"0" }, b"0", b"0", &b[11..]])
        else {
            return;
        };
        // The phone can't go on without a whole picture, and only the phone itself can make one. The same if the way back is too narrow for what
        // the phone sends, as nothing here can make it smaller.
        let (go, wants) = (o.first() == Some(&1), o.get(1) == Some(&1));
        stuck = if go { None } else { stuck.or_else(|| Some(Instant::now())) };
        let long = stuck.is_some_and(|s| s.elapsed() > Duration::from_secs(1));
        if (wants || long) && !whole && asked.elapsed() > Duration::from_secs(1) {
            let _ = run(app, &[b"call-broken"]);
            (asked, stuck) = (Instant::now(), None);
            got.lock().unwrap_or_else(|e| e.into_inner()).asked += 1;
        }
    }
}
