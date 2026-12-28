//! The files the page is made of, and what each may do. The desktop app has them inside of it. The program for the
//! terminal reads them from where it was built, so that a change shows without building it again.

use suite_host::server::Given;

/// The page can't connect to anything. Only the worker beside it can, and only to where it came from.
const PAGE_RULES: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
     img-src 'self' data: blob:; media-src blob:; frame-src blob:; font-src 'self'; worker-src 'self'; \
     connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const WORKER_RULES: &str = "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'";

/// What talks to the mail providers, by way of this program, and nothing else.
const LINE_RULES: &str = "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'";
/// What reads the mails of strangers. It can't connect to anything.
const READER_RULES: &str = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'";

const SCRIPT: &str = "text/javascript; charset=utf-8";

macro_rules! files {
    ($($name:tt $kind:expr;)*) => {
        fn body(name: &str) -> Option<(&'static str, Vec<u8>)> {
            match name {
                $($name => Some(($kind, read!($name)?)),)*
                _ => None,
            }
        }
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
    "font/inter.woff2" "font/woff2";
    "engine.wasm" "application/wasm";
    "worker.js" SCRIPT;
    "art.js" SCRIPT;
    "data.js" SCRIPT;
    "tape.js" SCRIPT;
    "zip.js" SCRIPT;
    "programs.js" SCRIPT;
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
    "real.js" SCRIPT;
    "app.js" SCRIPT;
}

/// Finds a file by its path, which begins with a slash.
pub fn find(path: &str) -> Option<Given> {
    let name = if path == "/" { "index.html" } else { path.strip_prefix('/')? };
    let (kind, body) = body(name)?;
    let rules = match name {
        "worker.js" => WORKER_RULES,
        "mail/line.js" => LINE_RULES,
        "mail/reader.js" => READER_RULES,
        _ => PAGE_RULES,
    };
    Some(Given { kind, rules, body })
}

/// Which host this is, which the worker asks for before anything else.
pub fn store(name: &str) -> Given {
    Given { kind: "text/plain", rules: "default-src 'none'", body: name.into() }
}
