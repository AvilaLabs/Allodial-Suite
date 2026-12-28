//! allodial-host FOLDER [PORT]

use std::net::TcpListener;
use std::sync::Arc;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let port = args.get(1).map_or(Some(7390), |p| p.parse::<u16>().ok());
    let (Some(folder), Some(port), true) = (args.first(), port, args.len() < 3) else {
        eprintln!("allodial-host FOLDER [PORT]");
        std::process::exit(2);
    };
    let run = || -> Result<(), String> {
        let host = suite_host::disk::DiskHost::open(folder.as_ref()).map_err(|e| e.to_string())?;
        let l = TcpListener::bind(("127.0.0.1", port)).map_err(|e| e.to_string())?;
        println!("Keeping everything in {folder}, listening on 127.0.0.1:{port}. Stop it with Ctrl-C.");
        suite_host::server::serve(l, Arc::new(host), None);
        Ok(())
    };
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1);
    }
}
