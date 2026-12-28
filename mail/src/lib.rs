//! What Allodial Mail does with the bytes of others: the connection to a provider, and what mails are made of. It runs in the
//! browser, in workers of its own, and never sees a key of Drive.

pub mod css;
pub mod html;
pub mod imap;
pub mod json;
pub mod line;
pub mod mime;
pub mod read;
pub mod text;
pub mod write;

#[cfg(target_arch = "wasm32")]
mod page;
