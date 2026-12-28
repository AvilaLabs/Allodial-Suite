//! What Allodial Mail does with the bytes of others: the connection to a provider, and what mails are made of. It runs in the
//! browser, in workers of its own, and never sees a key of Drive.

pub mod line;

#[cfg(target_arch = "wasm32")]
mod page;
