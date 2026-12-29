//! A chain of one's own for trying things: Bitcoin Core on this computer, with its own folder, stopped at the end.

use std::io::{Error, Result};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

pub struct Core {
    child: Child,
    cli: PathBuf,
    folder: PathBuf,
    port: u16,
}

impl Core {
    /// Starts it with the programs from `bin`. It uses `port` for other nodes and the next one for commands.
    pub fn start(bin: &Path, folder: &Path, port: u16) -> Result<Core> {
        let _ = std::fs::remove_dir_all(folder);
        std::fs::create_dir_all(folder)?;
        let child = Command::new(bin.join("bitcoind"))
            .arg("-regtest")
            .arg(format!("-datadir={}", folder.display()))
            .arg(format!("-bind=127.0.0.1:{port}"))
            .arg("-rpcbind=127.0.0.1")
            .arg("-rpcallowip=127.0.0.1")
            .arg(format!("-rpcport={}", port + 1))
            .args([
                "-listen=1",
                "-listenonion=0",
                "-discover=0",
                "-dnsseed=0",
                "-fixedseeds=0",
                "-natpmp=0",
                "-connect=0",
            ])
            .args(["-blockfilterindex=1", "-peerblockfilters=1", "-txindex=1", "-dbcache=8", "-maxmempool=5", "-par=1"])
            .args(["-fallbackfee=0.00002", "-debuglogfile=0", "-persistmempool=0", "-server=1"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        let c = Core { child, cli: bin.join("bitcoin-cli"), folder: folder.into(), port };
        let end = Instant::now() + Duration::from_secs(40);
        while let Err(e) = c.ask(&["getblockcount"]) {
            if Instant::now() > end {
                return Err(e);
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        c.ask(&["createwallet", "bank"])?;
        Ok(c)
    }

    pub fn node(&self) -> SocketAddr {
        SocketAddr::from(([127, 0, 0, 1], self.port))
    }

    /// What bitcoin-cli answers.
    pub fn ask(&self, what: &[&str]) -> Result<String> {
        let out = Command::new(&self.cli)
            .arg("-regtest")
            .arg(format!("-datadir={}", self.folder.display()))
            .arg("-rpcconnect=127.0.0.1")
            .arg(format!("-rpcport={}", self.port + 1))
            .args(what)
            .stdin(Stdio::null())
            .output()?;
        if !out.status.success() {
            return Err(Error::other(String::from_utf8_lossy(&out.stderr).trim().to_string()));
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    /// Makes blocks, and waits until the filters for them are there too.
    pub fn mine(&self, n: u32) -> Result<()> {
        let to = self.ask(&["-rpcwallet=bank", "getnewaddress"])?;
        self.ask(&["generatetoaddress", &n.to_string(), &to])?;
        self.filters()
    }

    pub fn filters(&self) -> Result<()> {
        let tip = self.ask(&["getbestblockhash"])?;
        let end = Instant::now() + Duration::from_secs(20);
        while let Err(e) = self.ask(&["getblockfilter", &tip]) {
            if Instant::now() > end {
                return Err(e);
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        Ok(())
    }

    /// Pays from the bank, which has mined everything.
    pub fn fund(&self, address: &str, sats: u64) -> Result<String> {
        self.ask(&["-rpcwallet=bank", "sendtoaddress", address, &coins(sats)])
    }
}

impl Drop for Core {
    fn drop(&mut self) {
        let _ = self.ask(&["stop"]);
        let end = Instant::now() + Duration::from_secs(20);
        while Instant::now() < end {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                let _ = std::fs::remove_dir_all(&self.folder);
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

/// An amount as Bitcoin Core wants it.
pub fn coins(sats: u64) -> String {
    format!("{}.{:08}", sats / 100_000_000, sats % 100_000_000)
}
