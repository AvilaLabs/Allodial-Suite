//! The messenger of the suite, without network, files or screen. docs/MESSAGES.md has the design.

pub mod away;
pub mod bell;
pub mod cbor;
pub mod change;
pub mod crowd;
pub mod device;
pub mod games;
pub mod group;
pub mod hello;
pub mod invite;
pub mod kin;
pub mod knock;
pub mod old;
pub mod phone;
pub mod pool;
pub mod prove;
pub use suite_core::qr;
pub mod ratchet;
pub mod rows;
pub mod seal;
pub mod talk;
pub mod tree;
pub mod turn;
pub mod what;
