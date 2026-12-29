//! Calls from a computer: a page for the browser on the same computer. The browser has the microphone, the camera and the codecs. What it encodes it
//! gives to this program, which sends it like the phone does.
//!
//! It only listens on this computer, and only answers a page that has the secret from the address it printed. So neither another page in the
//! browser nor another person on the computer can call or listen.

use crate::app::App;
use crate::random;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::Arc;
use suite_core::crypto::th;

const PAGE: &str = include_str!("page.html");
const MOST_HEAD: u64 = 16 * 1024;
const MOST_BODY: usize = 2 << 20;

/// Starts it, and gives the address to open.
pub fn open(app: Arc<App>, port: u16) -> Result<String, String> {
    let l = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).map_err(|e| format!("Port {port}: {e}"))?;
    let at = l.local_addr().map_err(|e| e.to_string())?.to_string();
    let mut b = [0; 16];
    random(&mut b);
    let secret: String = b.iter().map(|x| format!("{x:02x}")).collect();
    let link = format!("http://{at}/#{secret}");
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            let (app, at, secret) = (app.clone(), at.clone(), secret.clone());
            std::thread::spawn(move || talk(s, &app, &at, &secret));
        }
    });
    Ok(link)
}

fn talk(s: TcpStream, app: &App, at: &str, secret: &str) -> Option<()> {
    s.set_nodelay(true).ok()?;
    let mut out = s.try_clone().ok()?;
    let mut r = BufReader::new(s);
    loop {
        let mut head = (&mut r).take(MOST_HEAD);
        let mut line = String::new();
        head.read_line(&mut line).ok()?;
        let first = line.clone();
        let (mut len, mut host, mut pass) = (0, false, false);
        loop {
            line.clear();
            if head.read_line(&mut line).ok()? == 0 {
                return None;
            }
            let l = line.trim_end();
            if l.is_empty() {
                break;
            }
            let (name, value) = l.split_once(':')?;
            let value = value.trim();
            match name.to_ascii_lowercase().as_str() {
                "content-length" => len = value.parse().ok().filter(|n| *n <= MOST_BODY)?,
                // A page from somewhere else can give its own name this address, but then it asks for that name.
                "host" => host = value == at,
                // Compared by their hashes, so that the time it takes says nothing.
                "x-secret" => pass = th("page", &[value.as_bytes()]) == th("page", &[secret.as_bytes()]),
                _ => {}
            }
        }
        let mut body = vec![0; len];
        r.read_exact(&mut body).ok()?;
        let (status, kind, b) = if !host {
            ("403 Forbidden", "text/plain", vec![])
        } else if first.starts_with("GET / ") {
            ("200 OK", "text/html; charset=utf-8", PAGE.as_bytes().to_vec())
        } else if first.starts_with("POST /do ") && pass {
            ("200 OK", "application/octet-stream", answer(app, &body))
        } else {
            ("404 Not Found", "text/plain", vec![])
        };
        let head = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\n\
             Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; \
             connect-src 'self'; frame-ancestors 'none'\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n\r\n",
            b.len()
        );
        out.write_all(&[head.as_bytes(), &b].concat()).ok()?;
    }
}

/// Only calls, and who there is to call.
fn answer(app: &App, body: &[u8]) -> Vec<u8> {
    let mut b = body;
    let mut args = vec![];
    while let Some((len, rest)) = b.split_first_chunk::<4>() {
        let Some((part, rest)) = rest.split_at_checked(u32::from_be_bytes(*len) as usize) else { break };
        args.push(part.to_vec());
        b = rest;
    }
    if args.first().is_some_and(|w| w == b"call-result") {
        // What a page saw that was opened for a test.
        println!("result {}", args.get(1).map(|b| String::from_utf8_lossy(b)).unwrap_or_default());
        return vec![0];
    }
    if args.first().is_some_and(|w| w == b"call-line") {
        // How even the pictures were in a call that has ended. It comes from the page, so nothing in it may end the line.
        let line = String::from_utf8_lossy(args.get(1).map_or(&[][..], |b| b));
        println!("page: {}", line.chars().filter(|c| !c.is_control()).take(1000).collect::<String>());
        return vec![0];
    }
    let may = args.first().is_some_and(|w| w.starts_with(b"call-") || w == b"state");
    match if may { app.call(&args) } else { Err("There is no such command.".into()) } {
        Ok(b) => [&[0], &b[..]].concat(),
        Err(e) => [&[1], e.as_bytes()].concat(),
    }
}
