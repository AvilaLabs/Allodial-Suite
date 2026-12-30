//! For tests: `meet PORT FREE ROOM HASH` serves one meeting, with the name of the room and the hash of the leader's word in hex. What stands in
//! the folder MEET is given out as pages.
use std::sync::Arc;
use suite_host::meet::{serve, Rooms};
use suite_host::server::Given;

fn hex<const N: usize>(s: &str) -> [u8; N] {
    let b: Vec<u8> = (0..N).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap()).collect();
    b.try_into().unwrap()
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let rooms = Arc::new(Rooms::default());
    assert!(rooms.open([1; 32], hex(&a[3]), hex(&a[4]), a[2] == "free", Arc::new(|_| true)));
    let l = std::net::TcpListener::bind(("127.0.0.1", a[1].parse().unwrap())).unwrap();
    println!("ready");
    let root = std::env::var("MEET").unwrap_or_default();
    let page = move |path: &str| {
        let name = path.trim_start_matches('/');
        if root.is_empty() || name.contains("..") {
            return None;
        }
        let kind = match name.rsplit_once('.')?.1 {
            "html" => "text/html; charset=utf-8",
            "js" => "text/javascript",
            "css" => "text/css",
            "svg" => "image/svg+xml",
            "wasm" => "application/wasm",
            _ => "application/octet-stream",
        };
        let body = std::fs::read(format!("{root}/{name}")).ok()?;
        Some(Given { kind, rules: "default-src 'self' blob: 'wasm-unsafe-eval' 'unsafe-inline'", body })
    };
    serve(l, rooms, Arc::new(page));
}
