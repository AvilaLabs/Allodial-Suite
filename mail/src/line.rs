//! One connection to a provider. It has no socket. Bytes that came in are given to it, and it gives those that go out.
//!
//! Certificates are always checked against the authorities that Mozilla trusts, and there is no way around that. Before TLS has
//! begun, only the few words that lead to it can be said, so nothing of yours can go out in the clear.

use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore};
use std::io::{Read, Write};
use std::sync::Arc;

/// More than this without a turn for somebody else means that something is wrong.
const AT_ONCE: usize = 64 << 20;

pub struct Line {
    host: ServerName<'static>,
    /// None until TLS has begun.
    tls: Option<ClientConnection>,
    /// What still has to go out from before TLS.
    plain: Vec<u8>,
    asked: bool,
}

fn roots() -> RootCertStore {
    #[allow(unused_mut)]
    let mut roots = RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
    #[cfg(feature = "tried")]
    roots
        .add(rustls::pki_types::CertificateDer::from(&include_bytes!(env!("MAIL_TEST_CA"))[..]))
        .expect("the test's authority");
    roots
}

fn config() -> Arc<ClientConfig> {
    use std::sync::OnceLock;
    static CONFIG: OnceLock<Arc<ClientConfig>> = OnceLock::new();
    let make = || {
        // `ring` has nothing against quantum computers, which is what the warning is about. The other library of rustls that does isn't
        // made for browsers. The provider reads the mail anyway, and it takes the same connections from everybody else.
        #[allow(deprecated)]
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let c = ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .expect("TLS 1.2 and 1.3");
        let mut c = c.with_root_certificates(roots()).with_no_client_auth();
        // Nothing is kept from one connection to the next, so a provider can't tell by it that they belong together.
        c.resumption = rustls::client::Resumption::disabled();
        Arc::new(c)
    };
    CONFIG.get_or_init(make).clone()
}

/// What may be said before TLS.
fn harmless(b: &[u8]) -> bool {
    let Some(line) = std::str::from_utf8(b).ok().and_then(|s| s.strip_suffix("\r\n")) else { return false };
    let imap = line.split_once(' ').filter(|(tag, _)| tag.len() <= 8 && tag.bytes().all(|c| c.is_ascii_alphanumeric()));
    matches!(line, "EHLO [127.0.0.1]" | "STARTTLS" | "QUIT")
        || imap.is_some_and(|(_, w)| matches!(w, "CAPABILITY" | "STARTTLS" | "LOGOUT"))
}

impl Line {
    /// With `later` it begins without TLS, to ask for it.
    pub fn open(host: &str, later: bool) -> Result<Line, String> {
        let host = ServerName::try_from(host.to_string()).map_err(|_| format!("{host} isn’t the name of a server"))?;
        let mut l = Line { host, tls: None, plain: vec![], asked: false };
        if !later {
            l.begin()?;
        }
        Ok(l)
    }

    pub fn secure(&self) -> bool {
        self.tls.is_some()
    }

    /// Begins TLS. What came before it doesn't count, so nothing of it may be left over.
    pub fn begin(&mut self) -> Result<(), String> {
        if self.tls.is_none() {
            let mut tls = ClientConnection::new(config(), self.host.clone()).map_err(|e| why(&e))?;
            // A mail is said in one go, and it is often larger than what rustls holds by itself.
            tls.set_buffer_limit(None);
            self.tls = Some(tls);
        }
        Ok(())
    }

    /// Takes what came from the provider, and gives what it says.
    pub fn heard(&mut self, mut bytes: &[u8]) -> Result<Vec<u8>, String> {
        let Some(tls) = &mut self.tls else {
            // An answer to STARTTLS with more behind it would be somebody putting words into the provider's mouth.
            return if bytes.len() > 16 << 10 {
                Err("The server says too much before the connection is safe.".into())
            } else {
                Ok(bytes.to_vec())
            };
        };
        let mut out = Vec::new();
        while !bytes.is_empty() {
            tls.read_tls(&mut bytes).map_err(|e| e.to_string())?;
            let state = tls.process_new_packets().map_err(|e| why(&e))?;
            let n = state.plaintext_bytes_to_read();
            if out.len() + n > AT_ONCE {
                return Err("The server sends too much at once.".into());
            }
            let from = out.len();
            out.resize(from + n, 0);
            tls.reader().read_exact(&mut out[from..]).map_err(|e| e.to_string())?;
        }
        Ok(out)
    }

    pub fn say(&mut self, bytes: &[u8]) -> Result<(), String> {
        match &mut self.tls {
            Some(tls) => tls.writer().write_all(bytes).map_err(|e| e.to_string()),
            None if !self.asked && harmless(bytes) => {
                self.asked = bytes.ends_with(b"STARTTLS\r\n");
                self.plain.extend_from_slice(bytes);
                Ok(())
            }
            None => Err("The connection isn’t safe yet, so nothing is said over it.".into()),
        }
    }

    /// What has to go out now.
    pub fn wire(&mut self) -> Vec<u8> {
        let mut out = std::mem::take(&mut self.plain);
        if let Some(tls) = &mut self.tls {
            while tls.wants_write() && tls.write_tls(&mut out).is_ok() {}
        }
        out
    }

    pub fn ready(&self) -> bool {
        self.tls.as_ref().is_some_and(|t| !t.is_handshaking())
    }
}

/// What went wrong, for somebody who only wants their mail.
fn why(e: &rustls::Error) -> String {
    use rustls::CertificateError as C;
    use rustls::Error as E;
    match e {
        E::InvalidCertificate(C::Expired | C::ExpiredContext { .. }) => {
            "The certificate of the server has run out, or the clock of your computer is wrong. Nothing was sent."
                .into()
        }
        E::InvalidCertificate(C::NotValidYet | C::NotValidYetContext { .. }) => {
            "The certificate of the server isn’t valid yet, or the clock of your computer is wrong. Nothing was sent."
                .into()
        }
        E::InvalidCertificate(C::NotValidForName | C::NotValidForNameContext { .. }) => {
            "The server has a certificate for another name, so it may not be the one you want. Nothing was sent.".into()
        }
        E::InvalidCertificate(_) => {
            "The certificate of the server can’t be trusted, so it may not be the one you want. Nothing was sent."
                .into()
        }
        E::PeerIncompatible(_) | E::AlertReceived(_) => {
            "The server doesn’t offer an encrypted connection that is good enough. Nothing was sent.".into()
        }
        E::InvalidMessage(_) => "The server doesn’t speak TLS there. Nothing was sent.".into(),
        _ => format!("The encrypted connection failed ({e})."),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_large_mail_is_taken_whole() {
        let mut l = super::Line::open("example.com", false).unwrap();
        l.say(&vec![b'a'; 1 << 20]).unwrap();
    }
}
