//! Voice and video between two people. docs/CALLS.md has the design.
//!
//! Nothing in here opens a socket, looks at a clock or starts a thread. Whoever uses it says what time it is, in microseconds from any
//! beginning, and what came in. So a simulator can run a long call in a moment, and the same way each time.

pub mod call;
pub mod ear;
pub mod eye;
pub mod keys;
pub mod lag;
pub mod log;
pub mod mend;
pub mod note;
pub mod photo;
pub mod rate;
pub mod relay;
pub mod small;
pub mod strain;
pub mod wire;

/// Microseconds.
pub type Time = u64;
pub const MS: Time = 1000;
pub const SECOND: Time = 1_000_000;

pub type Random<'a> = &'a mut dyn FnMut(&mut [u8]);
