//! The files the page is made of, and what each may do. The desktop app has them inside of it. The program for the
//! terminal reads them from where it was built, so that a change shows without building it again.

use std::collections::hash_map::DefaultHasher;
use std::hash::Hasher;
use std::sync::OnceLock;
use suite_host::server::Given;

/// The page can't connect to anything. Only the worker beside it can, and only to where it came from.
const PAGE_RULES: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
     img-src 'self' data: blob:; media-src blob:; frame-src blob: 'self'; font-src 'self'; worker-src 'self'; \
     connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const WORKER_RULES: &str = "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'";

/// What talks to the mail providers, by way of this program, and nothing else.
const LINE_RULES: &str = "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'";
/// What reads the mails of strangers. It can't connect to anything.
const READER_RULES: &str = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'";

/// Carries files between the page and the app on a phone.
const CARRIER_RULES: &str = "default-src 'none'; connect-src 'self'; script-src 'self'";

/// What reads the pictures of the camera, and what makes pictures smaller. Neither can connect to anything, and neither has an engine.
const SCAN_RULES: &str = "default-src 'none'; script-src 'self'";

/// The page of a meeting, inside of Drive and for guests. It connects to the server that holds the meeting, which can be another one.
const MEET_RULES: &str = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; \
     media-src blob:; font-src 'self'; worker-src 'self'; connect-src 'self' wss: ws://127.0.0.1:*; form-action 'none'; base-uri 'none'; \
     frame-ancestors 'self'";

const SCRIPT: &str = "text/javascript; charset=utf-8";

macro_rules! files {
    ($($name:tt $kind:expr;)*) => {
        fn body(name: &str) -> Option<(&'static str, Vec<u8>)> {
            match name {
                $($name => Some(($kind, read!($name)?)),)*
                _ => None,
            }
        }
        const NAMES: &[&str] = &[$($name),*];
    };
}

#[cfg(feature = "inside")]
macro_rules! read {
    ("mail/engine.wasm") => {{
        #[cfg(feature = "tried")]
        let b = include_bytes!("../../web/mail/engine-tried.wasm");
        #[cfg(not(feature = "tried"))]
        let b = include_bytes!("../../web/mail/engine.wasm");
        Some(b.to_vec())
    }};
    ($name:literal) => {
        Some(include_bytes!(concat!("../../web/", $name)).to_vec())
    };
}
#[cfg(not(feature = "inside"))]
macro_rules! read {
    ("mail/engine.wasm") => {{
        let name = if cfg!(feature = "tried") { "engine-tried.wasm" } else { "engine.wasm" };
        std::fs::read(format!("{}/../web/mail/{name}", env!("CARGO_MANIFEST_DIR"))).ok()
    }};
    ($name:literal) => {
        std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../web/", $name)).ok()
    };
}

files! {
    "index.html" "text/html; charset=utf-8";
    "style.css" "text/css; charset=utf-8";
    "keymark.css" "text/css; charset=utf-8";
    "font/inter.woff2" "font/woff2";
    "font/sats.ttf" "font/ttf";
    "engine.wasm" "application/wasm";
    "worker.js" SCRIPT;
    "icons.js" SCRIPT;
    "art.js" SCRIPT;
    "typing.js" SCRIPT;
    "keywords.js" SCRIPT;
    "keymark.js" SCRIPT;
    "keyart.js" SCRIPT;
    "first.js" SCRIPT;
    "data.js" SCRIPT;
    "tape.js" SCRIPT;
    "zip.js" SCRIPT;
    "scan.js" SCRIPT;
    "scan-camera.js" SCRIPT;
    "scan-reader.js" SCRIPT;
    "shrink.js" SCRIPT;
    "scan.css" "text/css; charset=utf-8";
    "profile.js" SCRIPT;
    "parts.js" SCRIPT;
    "programs.js" SCRIPT;
    "pdf/pdf.css" "text/css; charset=utf-8";
    "pdf/base.js" SCRIPT;
    "pdf/names.js" SCRIPT;
    "pdf/parse.js" SCRIPT;
    "pdf/write.js" SCRIPT;
    "pdf/filters.js" SCRIPT;
    "pdf/color.js" SCRIPT;
    "pdf/jpeg.js" SCRIPT;
    "pdf/jpegwrite.js" SCRIPT;
    "pdf/jbig2.js" SCRIPT;
    "pdf/glyphs.js" SCRIPT;
    "pdf/fonts.js" SCRIPT;
    "pdf/content.js" SCRIPT;
    "pdf/pictures.js" SCRIPT;
    "pdf/draw.js" SCRIPT;
    "pdf/text.js" SCRIPT;
    "pdf/looks.js" SCRIPT;
    "pdf/engine.js" SCRIPT;
    "pdf/edit.js" SCRIPT;
    "pdf/fields.js" SCRIPT;
    "pdf/marks.js" SCRIPT;
    "pdf/pages.js" SCRIPT;
    "pdf/blackout.js" SCRIPT;
    "pdf/hidden.js" SCRIPT;
    "pdf/merge.js" SCRIPT;
    "pdf/take.js" SCRIPT;
    "pdf/sample.js" SCRIPT;
    "pdf/ui.js" SCRIPT;
    "pdf/view.js" SCRIPT;
    "pdf/tools.js" SCRIPT;
    "pdf/panels.js" SCRIPT;
    "pdf/pdf.js" SCRIPT;
    "pdf/worker.js" SCRIPT;
    "docs/docs.css" "text/css; charset=utf-8";
    "docs/format.js" SCRIPT;
    "docs/merge.js" SCRIPT;
    "docs/edit.js" SCRIPT;
    "docs/convert.js" SCRIPT;
    "docs/docx.js" SCRIPT;
    "docs/paste.js" SCRIPT;
    "docs/draw.js" SCRIPT;
    "docs/layout.js" SCRIPT;
    "docs/editor.js" SCRIPT;
    "docs/ui.js" SCRIPT;
    "docs/review.js" SCRIPT;
    "docs/math.js" SCRIPT;
    "docs/tools.js" SCRIPT;
    "docs/palette.js" SCRIPT;
    "docs/cards.js" SCRIPT;
    "docs/writing.js" SCRIPT;
    "sheets/sheets.css" "text/css; charset=utf-8";
    "sheets/base.js" SCRIPT;
    "sheets/numbers.js" SCRIPT;
    "sheets/parse.js" SCRIPT;
    "sheets/calc.js" SCRIPT;
    "sheets/functions.js" SCRIPT;
    "sheets/science.js" SCRIPT;
    "sheets/money.js" SCRIPT;
    "sheets/regex.js" SCRIPT;
    "sheets/pivot.js" SCRIPT;
    "sheets/file.js" SCRIPT;
    "sheets/book.js" SCRIPT;
    "sheets/things.js" SCRIPT;
    "sheets/excel.js" SCRIPT;
    "sheets/xlsx.js" SCRIPT;
    "sheets/csv.js" SCRIPT;
    "sheets/ui.js" SCRIPT;
    "sheets/chart.js" SCRIPT;
    "sheets/grid.js" SCRIPT;
    "sheets/field.js" SCRIPT;
    "sheets/view.js" SCRIPT;
    "sheets/clip.js" SCRIPT;
    "sheets/sheets.js" SCRIPT;
    "sheets/panels.js" SCRIPT;
    "sheets/tools.js" SCRIPT;
    "sheets/print.js" SCRIPT;
    "sheets/sample.js" SCRIPT;
    "forms/forms.css" "text/css; charset=utf-8";
    "forms/base.js" SCRIPT;
    "forms/fill.js" SCRIPT;
    "forms/sent.js" SCRIPT;
    "forms/file.js" SCRIPT;
    "forms/merge.js" SCRIPT;
    "forms/edit.js" SCRIPT;
    "forms/sums.js" SCRIPT;
    "forms/out.js" SCRIPT;
    "forms/samples.js" SCRIPT;
    "forms/ui.js" SCRIPT;
    "forms/builder.js" SCRIPT;
    "forms/results.js" SCRIPT;
    "forms/forms.js" SCRIPT;
    "calendar/calendar.css" "text/css; charset=utf-8";
    "calendar/time.js" SCRIPT;
    "calendar/repeat.js" SCRIPT;
    "calendar/file.js" SCRIPT;
    "calendar/ics.js" SCRIPT;
    "calendar/post.js" SCRIPT;
    "calendar/words.js" SCRIPT;
    "calendar/book.js" SCRIPT;
    "calendar/ui.js" SCRIPT;
    "calendar/views.js" SCRIPT;
    "calendar/form.js" SCRIPT;
    "calendar/calendar.js" SCRIPT;
    "calendar/sample.js" SCRIPT;
    "contacts/contacts.css" "text/css; charset=utf-8";
    "contacts/format.js" SCRIPT;
    "contacts/merge.js" SCRIPT;
    "contacts/book.js" SCRIPT;
    "contacts/find.js" SCRIPT;
    "contacts/same.js" SCRIPT;
    "contacts/vcard.js" SCRIPT;
    "contacts/csv.js" SCRIPT;
    "contacts/signature.js" SCRIPT;
    "contacts/given.js" SCRIPT;
    "contacts/ui.js" SCRIPT;
    "contacts/list.js" SCRIPT;
    "contacts/person.js" SCRIPT;
    "contacts/panels.js" SCRIPT;
    "contacts/contacts.js" SCRIPT;
    "contacts/sample.js" SCRIPT;
    "notes/notes.css" "text/css; charset=utf-8";
    "notes/format.js" SCRIPT;
    "notes/merge.js" SCRIPT;
    "notes/edit.js" SCRIPT;
    "notes/find.js" SCRIPT;
    "notes/convert.js" SCRIPT;
    "notes/draw.js" SCRIPT;
    "notes/board.js" SCRIPT;
    "notes/writer.js" SCRIPT;
    "notes/pen.js" SCRIPT;
    "notes/ui.js" SCRIPT;
    "slides/slides.css" "text/css; charset=utf-8";
    "slides/format.js" SCRIPT;
    "slides/themes.js" SCRIPT;
    "slides/merge.js" SCRIPT;
    "slides/edit.js" SCRIPT;
    "slides/forms.js" SCRIPT;
    "slides/convert.js" SCRIPT;
    "slides/pptx-read.js" SCRIPT;
    "slides/pptx-write.js" SCRIPT;
    "slides/draw.js" SCRIPT;
    "slides/write.js" SCRIPT;
    "slides/clip.js" SCRIPT;
    "slides/desk.js" SCRIPT;
    "slides/stage.js" SCRIPT;
    "slides/ui.js" SCRIPT;
    "slides/side.js" SCRIPT;
    "slides/show.js" SCRIPT;
    "photos/photos.css" "text/css; charset=utf-8";
    "photos/format.js" SCRIPT;
    "photos/merge.js" SCRIPT;
    "photos/book.js" SCRIPT;
    "photos/read.js" SCRIPT;
    "photos/dates.js" SCRIPT;
    "photos/towns.js" SCRIPT;
    "photos/learnt.js" SCRIPT;
    "photos/find.js" SCRIPT;
    "photos/write.js" SCRIPT;
    "photos/edit.js" SCRIPT;
    "photos/layout.js" SCRIPT;
    "photos/given.js" SCRIPT;
    "photos/plan.js" SCRIPT;
    "photos/unzip.js" SCRIPT;
    "photos/takeout.js" SCRIPT;
    "photos/ui.js" SCRIPT;
    "photos/library.js" SCRIPT;
    "photos/known.js" SCRIPT;
    "photos/grid.js" SCRIPT;
    "photos/editor.js" SCRIPT;
    "photos/viewer.js" SCRIPT;
    "photos/albums.js" SCRIPT;
    "photos/show.js" SCRIPT;
    "photos/bring.js" SCRIPT;
    "photos/photos.js" SCRIPT;
    "photos/drive.js" SCRIPT;
    "mail/engine.wasm" "application/wasm";
    "mail/line.js" SCRIPT;
    "mail/reader.js" SCRIPT;
    "mail/engine.js" SCRIPT;
    "mail/mail.css" "text/css; charset=utf-8";
    "mail/words.js" SCRIPT;
    "mail/files.js" SCRIPT;
    "mail/workers.js" SCRIPT;
    "mail/box.js" SCRIPT;
    "mail/sync.js" SCRIPT;
    "mail/ui.js" SCRIPT;
    "mail/signs.js" SCRIPT;
    "mail/rich.js" SCRIPT;
    "mail/providers.js" SCRIPT;
    "mail/letter.js" SCRIPT;
    "mail/compose.js" SCRIPT;
    "mail/setup.js" SCRIPT;
    "mail/mail.js" SCRIPT;
    "mail/drive.js" SCRIPT;
    "drafts.js" SCRIPT;
    "phone/phone.css" "text/css; charset=utf-8";
    "phone/phone.js" SCRIPT;
    "phone/send.js" SCRIPT;
    "phone/line.js" SCRIPT;
    "real.js" SCRIPT;
    "apps.js" SCRIPT;
    "device.js" SCRIPT;
    "servers.js" SCRIPT;
    "device.css" "text/css; charset=utf-8";
    "app.js" SCRIPT;
    "meetings.js" SCRIPT;
    "meet/index.html" "text/html; charset=utf-8";
    "meet/meet.css" "text/css; charset=utf-8";
    "meet/icon.svg" "image/svg+xml";
    "meet/media.js" SCRIPT;
    "meet/meet.js" SCRIPT;
    "meet/work.js" SCRIPT;
    "meet/line.js" SCRIPT;
    "meet/card.js" SCRIPT;
    "meet/engine.wasm" "application/wasm";
}

/// Which version of the page this program has. A page asks for some of its files later, and says which version it is then.
fn version() -> &'static str {
    static VERSION: OnceLock<String> = OnceLock::new();
    VERSION.get_or_init(|| {
        let mut all = DefaultHasher::new();
        for (_, bytes) in NAMES.iter().filter_map(|n| body(n)) {
            all.write(&bytes);
        }
        format!("{:016x}", all.finish())
    })
}

/// Finds a file by its path, which begins with a slash. If it begins with a version, there is nothing if this program has another one,
/// so a page never gets parts of two.
pub fn find(path: &str) -> Option<Given> {
    let name = if path == "/" { "index.html" } else { path.strip_prefix('/')? };
    let name = match name.strip_prefix("version-") {
        Some(rest) => rest.strip_prefix(version())?.strip_prefix('/')?,
        None => name,
    };
    let name = if name == "meet/" { "meet/index.html" } else { name };
    let (kind, mut body) = body(name)?;
    if name == "index.html" {
        let told = format!("<html lang=\"en\" data-version=\"{}\">", version());
        body = String::from_utf8_lossy(&body).replacen("<html lang=\"en\">", &told, 1).into_bytes();
    }
    let rules = match name {
        "worker.js" => WORKER_RULES,
        "mail/line.js" => LINE_RULES,
        "mail/reader.js" => READER_RULES,
        "phone/line.js" => CARRIER_RULES,
        "scan-reader.js" | "shrink.js" => SCAN_RULES,
        n if n.starts_with("meet/") => MEET_RULES,
        _ => PAGE_RULES,
    };
    Some(Given { kind, rules, body })
}

/// What a server gives to browsers that come to a meeting: only the page for that.
pub fn for_guests(path: &str) -> Option<Given> {
    find(path).filter(|_| path.starts_with("/meet/") || path == "/font/inter.woff2")
}

/// Browsers give out the camera only to a page with https, or to one from the same computer.
pub fn is_for_meetings(address: &str) -> bool {
    let near = address.strip_prefix("http://127.0.0.1:").is_some_and(|p| p.parse::<u16>().is_ok());
    let name = address.strip_prefix("https://").map(|n| n.trim_end_matches('/'));
    near || name.is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || ".-:".contains(c)))
}

/// Which host this is, which the worker asks for before anything else.
pub fn store(name: &str) -> Given {
    Given { kind: "text/plain", rules: "default-src 'none'", body: name.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_gets_no_parts_of_another_version() {
        let index = String::from_utf8(find("/").unwrap().body).unwrap();
        assert!(index.contains(&format!("data-version=\"{}\"", version())));
        assert!(find("/docs/format.js").is_some());
        assert!(find(&format!("/version-{}/docs/format.js", version())).is_some());
        assert!(find("/version-0123456789abcdef/docs/format.js").is_none());
    }

    #[test]
    fn every_part_of_a_program_is_there() {
        let parts = String::from_utf8(find("/parts.js").unwrap().body).unwrap();
        let mut n = 0;
        for line in parts.lines() {
            let (Some((app, rest)), Some(list)) = (line.trim().split_once(':'), line.split('\'').rev().nth(1)) else {
                continue;
            };
            if rest.contains("parts:") {
                assert!(find(&format!("/{app}/{app}.css")).is_some(), "{app}");
                for part in list.split(' ') {
                    assert!(find(&format!("/{app}/{part}.js")).is_some(), "{app}/{part}");
                    n += 1;
                }
            }
        }
        assert!(n > 150);
    }
}
