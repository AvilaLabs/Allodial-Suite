//! allodial-messages person FOLDER HOST NUMBER NAME [PACE]
//! allodial-messages host FOLDER PORT [ADDRESS [LISTEN]]
//!
//! The first is the messenger in a terminal, as one of four made-up people whose seeds everybody knows. It is there to try things out
//! and to be the other one while the app is tested. Each line is a command, with | between its parts.

use std::io::{BufRead, Read, Write};
use std::net::{IpAddr, TcpListener};
use std::path::Path;
use std::sync::Arc;
use suite_messages::qr;
use suite_messages_run::app::{App, PEOPLE};

const HELP: &str = "\
state | talk|N | self | invite|NAME | accept|LETTERS|NAME | confirm|N|CODE | compared|N|1
write|N|TEXT||EFFECT|SECONDS | react|N|ID|MARK | delete|N|ID | save|N|ID|PATH
edit|N|ID|TEXT | take-back|N|ID | rows|N|SINCE|MOST| | find|WORDS|N or 0 | forward|N|ID|TO
file|N|NAME|@PATH|WIDTH|HEIGHT|@SMALL PATH||0|0|TEXT | voice|N|@PATH|MS|@WAVE PATH||0|0 | set-face|N|0|@PATH     @ stands for what is in a file
attach|N|NAME|@PATH|WIDTH|HEIGHT|@SMALL PATH | detach|N|ID | send-tray|N|ID,ID|TEXT||EFFECT|SECONDS | send|N|PATH|TEXT
ask|N|ABOUT | prove|N|ID|1 | approve | refuse
game|N|KIND|0 | play|N|ID|MOVE IN HEX | hide|N|ID|SHIPS IN HEX | game-at|N|ID|MOVE | watched|N|ID
round|N|ID | found|N|ID|WORD | round-over
code|LETTERS | scan|PICTURE.pgm
calls|PORT|ADDRESS:PORT      a page for the browser of this computer, and where the other one can reach it directly if that may be
echo|voice|CODEC            answers each call and sends back what comes, with the voice or `quiet`, and only with h264, hevc or av1 if it says so
echo|said                   how even the pictures of the last calls were
echo|log|PATH               writes down what happens to each picture and packet. Without a path it stops
echo|line|LOSS|KBIT|HOLD    makes the line worse both ways: percent lost, room or 0 for all there is, and milliseconds in which nothing passes
open-old | close-old | remove|N | go-on|N | wait|VERSION|MS | quit";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let r = match args[..] {
        ["host", folder, port] => host(folder, port, None, None),
        ["host", folder, port, address] => host(folder, port, Some(address), None),
        ["host", folder, port, address, listen] => host(folder, port, Some(address), Some(listen)),
        ["person", folder, host, n, name] => person(folder, host, n, name, "1"),
        ["person", folder, host, n, name, pace] => person(folder, host, n, name, pace),
        _ => Err("allodial-messages person FOLDER HOST NUMBER NAME [PACE]\n\
                  allodial-messages host FOLDER PORT [ADDRESS [LISTEN]]"
            .into()),
    };
    if let Err(e) = r {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

/// The host of the suite. With an address, other devices can reach it there, over a protected connection and with the code that is
/// printed. Without one it is only for this computer. LISTEN is the address to listen on if it is another one.
fn host(folder: &str, port: &str, address: Option<&str>, listen: Option<&str>) -> Result<(), String> {
    let port: u16 = port.parse().map_err(|_| "This isn't a port.")?;
    let h = Arc::new(suite_host::disk::DiskHost::open(folder.as_ref()).map_err(|e| e.to_string())?);
    let at = match (listen, address) {
        (Some(l), _) => l.parse().map_err(|_| "Write where to listen like 192.168.1.20.")?,
        (None, Some(a)) => listen_at(a)?,
        (None, None) => IpAddr::from([127, 0, 0, 1]),
    };
    let l = TcpListener::bind((at, port)).map_err(|e| format!("{at}:{port}: {e}"))?;
    println!("Keeping everything in {folder}, on {at} and port {port}. Stop it with Ctrl-C.");
    let Some(address) = address else {
        suite_host::server::serve(l, h, None);
        return Ok(());
    };
    let door = suite_host::guard::door(folder.as_ref()).map_err(|e| e.to_string())?;
    let way = door.way(&if address.contains(':') { address.into() } else { format!("{address}:{port}") }).letters();
    if suite_core::tunnel::Way::read(&way).is_none() {
        return Err("This isn't an address. Write it like 192.168.1.20 or home.example.".into());
    }
    println!("This is its code. Whoever has it can use this host, so only give it to them.\n\n{way}\n");
    println!("{}", String::from_utf8_lossy(&code(&way)?));
    // Calls use the same port, but UDP.
    let calls = std::net::UdpSocket::bind((at, port)).map_err(|e| format!("{at}:{port} (UDP): {e}"))?;
    let calls = suite_host::calls::Calls::open(calls).map_err(|e| e.to_string())?;
    suite_host::guard::serve_all(l, h, Some(calls), door);
    Ok(())
}

/// Where to listen, for an address that other devices use. If it is one of this computer, only there. A name, or the address of a router
/// that passes everything on, says nothing about where it comes in, so then it is everywhere.
fn listen_at(address: &str) -> Result<IpAddr, String> {
    let ip = address.parse().or_else(|_| address.parse().map(|a: std::net::SocketAddr| a.ip()));
    let Ok(ip) = ip else {
        let own = address.starts_with("localhost");
        return Ok(IpAddr::from(if own { [127, 0, 0, 1] } else { [0; 4] }));
    };
    let near = match ip {
        IpAddr::V4(v) => v.is_loopback() || v.is_private() || v.is_link_local(),
        IpAddr::V6(v) => v.is_loopback(),
    };
    match std::net::UdpSocket::bind((ip, 0)) {
        Ok(_) => Ok(ip),
        Err(_) if near => Err(format!("This computer doesn't have the address {ip}.")),
        Err(_) => Ok(IpAddr::from([0; 4])),
    }
}

fn person(folder: &str, host: &str, n: &str, name: &str, pace: &str) -> Result<(), String> {
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let app = Arc::new(App::open(Path::new(folder), key(Path::new(folder))?)?);
    app.calls.listen_at(None);
    let run = |a: &[&str]| app.call(&a.iter().map(|s| s.as_bytes().to_vec()).collect::<Vec<_>>());
    if !String::from_utf8_lossy(&run(&["state"])?).contains("\"ready\":true") {
        let n: usize = n.parse().ok().filter(|n| (1..=4).contains(n)).ok_or("The number is from 1 to 4.")?;
        println!("This is for trying out. Everybody knows these words: {}", PEOPLE[n - 1]);
        run(&["setup", &(n - 1).to_string(), host, pace, name])?;
        for _ in 0..3 {
            run(&["approve"])?;
        }
    }
    println!("{HELP}");
    for line in std::io::stdin().lock().lines() {
        let line = line.map_err(|e| e.to_string())?;
        let parts: Vec<&str> = line.split('|').map(str::trim).collect();
        let out = match parts[..] {
            [""] => continue,
            ["quit"] => break,
            ["send", n, path] | ["send", n, path, _] => std::fs::read(path).map_err(|e| e.to_string()).and_then(|b| {
                let name = path.rsplit('/').next().unwrap_or(path);
                let mut a: Vec<Vec<u8>> = ["file", n, name].iter().map(|s| s.as_bytes().to_vec()).collect();
                a.push(b);
                a.extend(
                    ["0", "0", "", "", "0", "0", parts.get(3).unwrap_or(&"")].iter().map(|s| s.as_bytes().to_vec()),
                );
                app.call(&a)
            }),
            ["save", n, id, path] => run(&["whole", n, id])
                .and_then(|b| std::fs::write(path, b).map_err(|e| e.to_string()))
                .map(|()| b"{}".to_vec()),
            ["file" | "attach" | "voice" | "set-face", ..] => parts
                .iter()
                .map(|p| match p.strip_prefix('@') {
                    Some(path) => std::fs::read(path).map_err(|e| e.to_string()),
                    None => Ok(p.as_bytes().to_vec()),
                })
                .collect::<Result<Vec<_>, _>>()
                .and_then(|a| app.call(&a)),
            ["code", letters] => code(letters),
            ["scan", path] => scan(path),
            ["calls", port, ref at @ ..] => calls(&app, port, at.first().copied()),
            ["echo", ref how @ ..] => echo(&app, how),
            _ => run(&parts),
        };
        match out {
            Ok(b) => println!("{}", String::from_utf8_lossy(&b)),
            Err(e) => println!("! {e}"),
        }
        let _ = std::io::stdout().flush();
    }
    app.stop();
    Ok(())
}

/// The page for calls. Without an address this computer isn't told to others, and calls go through the host.
fn calls(app: &Arc<App>, port: &str, at: Option<&str>) -> Result<Vec<u8>, String> {
    let port = port.parse().map_err(|_| "This isn't a port.")?;
    if let Some(at) = at.filter(|a| !a.is_empty()) {
        let at: std::net::SocketAddr = at.parse().map_err(|_| "Write it like 192.168.1.20:7641.")?;
        if at.ip().is_unspecified() {
            return Err("Write the one address that the others should use.".into());
        }
        app.calls.listen_at(Some(at));
    }
    let link = suite_messages_run::page::open(app.clone(), port)?;
    Ok(format!("Open {link} in a browser on this computer. Whoever has this link can call as you.").into_bytes())
}

fn echo(app: &Arc<App>, how: &[&str]) -> Result<Vec<u8>, String> {
    if how == ["said"] {
        // There is nothing in them that would have to be written in another way.
        let all: Vec<String> = suite_messages_run::echo::said().iter().map(|l| format!("\"{l}\"")).collect();
        return Ok(format!("{{\"calls\":[{}]}}", all.join(",")).into_bytes());
    }
    match how {
        ["log"] => return suite_messages_run::echo::log(None).map(|()| b"{}".to_vec()),
        ["log", path] => return suite_messages_run::echo::log(Some(path)).map(|()| b"{}".to_vec()),
        ["line", loss, kbit, hold] => {
            let n = |s: &str| s.parse::<f64>().ok().filter(|n| *n >= 0.0).ok_or("This isn't a number.");
            app.calls.make_worse((n(loss)? * 10.0) as u64, (n(kbit)? * 1000.0) as u64, (n(hold)? * 1000.0) as u64);
            return Ok(b"{}".to_vec());
        }
        _ => {}
    }
    let codecs: &[u8] = match how.get(1).copied().unwrap_or("") {
        "" => &[3, 2, 1],
        "h264" => &[1],
        "hevc" => &[2],
        "av1" => &[3],
        _ => return Err("The codec is h264, hevc or av1.".into()),
    };
    suite_messages_run::echo::open(app.clone(), how.first() == Some(&"voice"), codecs)?;
    Ok(b"{\"echo\":true}".to_vec())
}

/// Two rows of the code in one line of text, light on dark.
fn code(letters: &str) -> Result<Vec<u8>, String> {
    let c = qr::write(&letters.to_ascii_uppercase()).ok_or("This doesn't fit in a code.")?;
    let n = c.side as i32;
    let dark = |x: i32, y: i32| (0..n).contains(&x) && (0..n).contains(&y) && c.dark[(y * n + x) as usize];
    let mut out = String::new();
    for y in (-2..n + 2).step_by(2) {
        out.extend((-2..n + 2).map(|x| match (dark(x, y), dark(x, y + 1)) {
            (false, false) => '\u{2588}',
            (false, true) => '\u{2580}',
            (true, false) => '\u{2584}',
            (true, true) => ' ',
        }));
        out.push('\n');
    }
    Ok(out.into_bytes())
}

/// Reads a code from a picture in the simplest format there is, P5.
fn scan(path: &str) -> Result<Vec<u8>, String> {
    let b = std::fs::read(path).map_err(|e| e.to_string())?;
    let mut parts = b.splitn(4, |c| c.is_ascii_whitespace());
    let mut next = || parts.next().and_then(|p| std::str::from_utf8(p).ok()).unwrap_or_default().to_string();
    let (kind, w, h) = (next(), next().parse().unwrap_or(0), next().parse().unwrap_or(0));
    if kind != "P5" || b.len() < w * h {
        return Err("This isn't a picture in the format P5.".into());
    }
    qr::read(&b[b.len() - w * h..], w, h).map(String::into_bytes).ok_or_else(|| "There is no code in it.".into())
}

/// The key for the notes lies beside them here, so whoever has the folder can read it. The phone keeps it in Android's key store.
fn key(folder: &Path) -> Result<[u8; 32], String> {
    let path = folder.join("key");
    if let Ok(mut f) = std::fs::File::open(&path) {
        let mut k = [0; 32];
        f.read_exact(&mut k).map_err(|e| e.to_string())?;
        return Ok(k);
    }
    let mut k = [0; 32];
    suite_messages_run::random(&mut k);
    use std::os::unix::fs::OpenOptionsExt;
    let f = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&path);
    f.and_then(|mut f| f.write_all(&k)).map_err(|e| e.to_string())?;
    Ok(k)
}
