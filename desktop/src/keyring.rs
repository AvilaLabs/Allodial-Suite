//! A key in the keyring of the system, which opens with your login. What the app writes down about Drive is sealed under
//! it. The key of Drive itself is in there too, so nobody who only has the disk gets it.

use crate::gtk::{c, taken, Obj};
use std::ffi::{c_char, c_int, c_void, CString};
use std::path::Path;
use std::ptr::null_mut;
use suite_core::crypto::Key;

/// What libsecret wants to know about the kind of entry: its name, and which attributes it has.
#[repr(C)]
struct Kind {
    name: *const c_char,
    flags: c_int,
    attributes: [Attribute; 32],
    reserved: [*mut c_void; 8],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Attribute {
    name: *const c_char,
    /// 0 is text.
    kind: c_int,
}

// WebKit needs it as well, so it is there. The whole name saves a package for building.
#[link(name = "libsecret-1.so.0", modifiers = "+verbatim")]
extern "C" {
    fn secret_password_storev_sync(
        kind: *const Kind,
        attributes: Obj,
        collection: *const c_char,
        label: *const c_char,
        password: *const c_char,
        cancel: Obj,
        error: *mut Obj,
    ) -> c_int;
    fn secret_password_lookupv_sync(kind: *const Kind, attributes: Obj, cancel: Obj, error: *mut Obj) -> *mut c_char;
}

#[link(name = "glib-2.0")]
extern "C" {
    fn g_hash_table_new(hash: *const c_void, equal: *const c_void) -> Obj;
    fn g_hash_table_insert(t: Obj, key: *const c_char, value: *const c_char) -> c_int;
    fn g_hash_table_unref(t: Obj);
    fn g_str_hash(s: *const c_void) -> u32;
    fn g_str_equal(a: *const c_void, b: *const c_void) -> c_int;
    fn g_error_free(e: Obj);
}

/// The key for the Drive in this folder, or a new one from `fresh` if there is none. Nothing comes back if there is no
/// keyring or somebody said no to opening it. It may wait for that, so it isn't for the thread of the window.
pub fn lock(home: &Path, fresh: impl FnOnce() -> Option<Key>) -> Option<Key> {
    let entry = Entry::of(home);
    let key = match entry.find()? {
        Some(key) => key,
        None => {
            entry.keep(&fresh()?)?;
            entry.find()?? // so it is known to be in there
        }
    };
    Some(key)
}

struct Entry {
    names: [CString; 3],
    home: CString,
}

impl Entry {
    fn of(home: &Path) -> Entry {
        let home = std::fs::canonicalize(home).unwrap_or_else(|_| home.into());
        Entry { names: [c("org.avilalabs.AllodialDrive"), c("folder"), c("default")], home: c(&home.to_string_lossy()) }
    }

    fn with<T>(&self, f: impl FnOnce(&Kind, Obj, *mut Obj) -> T) -> Option<T> {
        let mut attributes = [Attribute { name: std::ptr::null(), kind: 0 }; 32];
        attributes[0].name = self.names[1].as_ptr();
        let kind = Kind { name: self.names[0].as_ptr(), flags: 0, attributes, reserved: [null_mut(); 8] };
        unsafe {
            let hash = g_str_hash as unsafe extern "C" fn(*const c_void) -> u32;
            let equal = g_str_equal as unsafe extern "C" fn(*const c_void, *const c_void) -> c_int;
            let t = g_hash_table_new(hash as *const c_void, equal as *const c_void);
            g_hash_table_insert(t, self.names[1].as_ptr(), self.home.as_ptr());
            let mut error = null_mut();
            let r = f(&kind, t, &mut error);
            g_hash_table_unref(t);
            if !error.is_null() {
                g_error_free(error);
                return None;
            }
            Some(r)
        }
    }

    /// `None` if there is no keyring, and `Some(None)` if it has no such entry.
    fn find(&self) -> Option<Option<Key>> {
        let found = self.with(|kind, t, e| unsafe { secret_password_lookupv_sync(kind, t, null_mut(), e) })?;
        Some(if found.is_null() { None } else { unhex(&unsafe { taken(found) }) })
    }

    fn keep(&self, key: &Key) -> Option<()> {
        let (label, hex) = (c("Allodial Drive"), c(&suite_core::rows::hex(key)));
        let stored = self.with(|kind, t, e| unsafe {
            let place = self.names[2].as_ptr();
            secret_password_storev_sync(kind, t, place, label.as_ptr(), hex.as_ptr(), null_mut(), e)
        })?;
        (stored != 0).then_some(())
    }
}

fn unhex(s: &str) -> Option<Key> {
    let b: Option<Vec<u8>> =
        s.as_bytes().chunks(2).map(|c| u8::from_str_radix(std::str::from_utf8(c).ok()?, 16).ok()).collect();
    b?.try_into().ok()
}
