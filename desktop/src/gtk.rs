//! The few functions of GTK and WebKit that the app uses, declared by hand. They come with the system.
//!
//! All of them may only be called on the thread that began with GTK, except `g_idle_add`.

#![allow(non_camel_case_types)]

use std::ffi::{c_char, c_int, c_uint, c_void, CStr, CString};

/// Any object of theirs.
pub type Obj = *mut c_void;
pub type Callback = unsafe extern "C" fn();

#[link(name = "gdk-3")]
extern "C" {
    pub fn gdk_display_get_monitor_at_window(d: Obj, w: Obj) -> Obj;
}

#[link(name = "gtk-3")]
extern "C" {
    pub fn gtk_application_new(id: *const c_char, flags: c_int) -> Obj;
    pub fn gtk_application_window_new(app: Obj) -> Obj;
    pub fn gtk_window_new(kind: c_int) -> Obj;
    pub fn gtk_window_set_title(w: Obj, title: *const c_char);
    pub fn gtk_window_set_default_size(w: Obj, width: c_int, height: c_int);
    pub fn gtk_window_set_transient_for(w: Obj, parent: Obj);
    pub fn gtk_window_set_icon_name(w: Obj, name: *const c_char);
    pub fn gtk_window_present(w: Obj);
    pub fn gtk_container_add(c: Obj, child: Obj);
    #[cfg(feature = "tried")]
    pub fn gtk_bin_get_child(b: Obj) -> Obj;
    pub fn gtk_widget_show_all(w: Obj);
    pub fn gtk_widget_destroy(w: Obj);
    pub fn gtk_widget_get_window(w: Obj) -> Obj;
    pub fn gtk_widget_get_display(w: Obj) -> Obj;
    pub fn gtk_file_chooser_native_new(
        title: *const c_char,
        parent: Obj,
        action: c_int,
        accept: *const c_char,
        cancel: *const c_char,
    ) -> Obj;
    pub fn gtk_file_chooser_get_filename(c: Obj) -> *mut c_char;
    pub fn gtk_file_chooser_set_create_folders(c: Obj, yes: c_int);
    pub fn gtk_native_dialog_run(d: Obj) -> c_int;
    pub fn gtk_show_uri_on_window(w: Obj, uri: *const c_char, time: u32, error: *mut Obj) -> c_int;
}
pub const SELECT_FOLDER: c_int = 2;
pub const ACCEPT: c_int = -3;

#[link(name = "gio-2.0")]
extern "C" {
    pub fn g_application_run(app: Obj, argc: c_int, argv: *mut *mut c_char) -> c_int;
    pub fn g_application_quit(app: Obj);
    pub fn g_input_stream_read_all(
        s: Obj,
        buffer: *mut u8,
        count: usize,
        read: *mut usize,
        cancel: Obj,
        error: *mut Obj,
    ) -> c_int;
    pub fn g_memory_input_stream_new_from_data(
        data: *const c_void,
        len: isize,
        free: Option<unsafe extern "C" fn(*mut c_void)>,
    ) -> Obj;
}
/// Another start of the app only brings the window of the first one to the front, except with this.
pub const NON_UNIQUE: c_int = 32;

#[link(name = "gobject-2.0")]
extern "C" {
    pub fn g_signal_connect_data(o: Obj, signal: *const c_char, f: Callback, data: Obj, free: Obj, flags: c_int)
        -> u64;
    pub fn g_type_check_instance_is_a(o: Obj, kind: usize) -> c_int;
    pub fn g_object_ref(o: Obj) -> Obj;
    pub fn g_object_unref(o: Obj);
}

#[link(name = "glib-2.0")]
extern "C" {
    pub fn g_idle_add(f: unsafe extern "C" fn(Obj) -> c_int, data: Obj) -> c_uint;
    pub fn g_free(p: *mut c_void);
    pub fn g_memdup2(p: *const c_void, n: usize) -> *mut c_void;
    pub fn g_set_prgname(name: *const c_char);
    pub fn g_set_application_name(name: *const c_char);
    pub fn g_get_user_special_dir(which: c_int) -> *const c_char;
    pub fn g_filename_to_uri(path: *const c_char, host: *const c_char, error: *mut Obj) -> *mut c_char;
}
pub const DOWNLOADS: c_int = 2;

#[link(name = "soup-3.0")]
extern "C" {
    pub fn soup_message_headers_new(kind: c_int) -> Obj;
    pub fn soup_message_headers_append(h: Obj, name: *const c_char, value: *const c_char);
}
pub const RESPONSE: c_int = 1;

#[link(name = "javascriptcoregtk-4.1")]
extern "C" {
    pub fn jsc_value_to_string(v: Obj) -> *mut c_char;
}

#[link(name = "webkit2gtk-4.1")]
extern "C" {
    pub fn webkit_website_data_manager_new(first: *const c_char, ...) -> Obj;
    pub fn webkit_web_context_new_with_website_data_manager(m: Obj) -> Obj;
    pub fn webkit_web_context_new_ephemeral() -> Obj;
    pub fn webkit_web_context_set_sandbox_enabled(c: Obj, yes: c_int);
    pub fn webkit_web_context_register_uri_scheme(
        c: Obj,
        scheme: *const c_char,
        f: unsafe extern "C" fn(Obj, Obj),
        data: Obj,
        free: Obj,
    );
    pub fn webkit_web_context_get_security_manager(c: Obj) -> Obj;
    pub fn webkit_security_manager_register_uri_scheme_as_secure(m: Obj, scheme: *const c_char);
    pub fn webkit_security_manager_register_uri_scheme_as_cors_enabled(m: Obj, scheme: *const c_char);
    pub fn webkit_web_view_new_with_context(c: Obj) -> Obj;
    pub fn webkit_web_view_new_with_related_view(v: Obj) -> Obj;
    pub fn webkit_web_view_get_user_content_manager(v: Obj) -> Obj;
    pub fn webkit_user_content_manager_register_script_message_handler(m: Obj, name: *const c_char) -> c_int;
    pub fn webkit_javascript_result_get_js_value(r: Obj) -> Obj;
    pub fn webkit_web_view_load_uri(v: Obj, uri: *const c_char);
    pub fn webkit_web_view_get_uri(v: Obj) -> *const c_char;
    pub fn webkit_user_media_permission_request_get_type() -> usize;
    pub fn webkit_user_media_permission_is_for_audio_device(r: Obj) -> c_int;
    pub fn webkit_user_media_permission_is_for_video_device(r: Obj) -> c_int;
    pub fn webkit_user_media_permission_is_for_display_device(r: Obj) -> c_int;
    pub fn webkit_permission_request_allow(r: Obj);
    pub fn webkit_permission_request_deny(r: Obj);
    #[cfg(feature = "tried")]
    pub fn webkit_web_view_get_settings(v: Obj) -> Obj;
    #[cfg(feature = "tried")]
    pub fn webkit_settings_set_enable_mock_capture_devices(s: Obj, yes: c_int);
    pub fn webkit_web_view_try_close(v: Obj);
    pub fn webkit_web_view_evaluate_javascript(
        v: Obj,
        script: *const c_char,
        len: isize,
        world: *const c_char,
        source: *const c_char,
        cancel: Obj,
        done: Obj,
        data: Obj,
    );
    pub fn webkit_uri_scheme_request_get_uri(r: Obj) -> *const c_char;
    pub fn webkit_uri_scheme_request_get_http_method(r: Obj) -> *const c_char;
    pub fn webkit_uri_scheme_request_get_http_body(r: Obj) -> Obj;
    pub fn webkit_uri_scheme_request_finish_with_response(r: Obj, response: Obj);
    pub fn webkit_uri_scheme_response_new(stream: Obj, len: i64) -> Obj;
    pub fn webkit_uri_scheme_response_set_status(r: Obj, code: c_uint, reason: *const c_char);
    pub fn webkit_uri_scheme_response_set_content_type(r: Obj, kind: *const c_char);
    pub fn webkit_uri_scheme_response_set_http_headers(r: Obj, headers: Obj);
    pub fn webkit_navigation_policy_decision_get_navigation_action(d: Obj) -> Obj;
    pub fn webkit_navigation_action_get_request(a: Obj) -> Obj;
    pub fn webkit_navigation_action_is_user_gesture(a: Obj) -> c_int;
    pub fn webkit_uri_request_get_uri(r: Obj) -> *const c_char;
    pub fn webkit_policy_decision_ignore(d: Obj);
    pub fn webkit_hit_test_result_context_is_editable(h: Obj) -> c_int;
    pub fn webkit_download_set_destination(d: Obj, uri: *const c_char);
}
/// The kinds of decisions about a page: where to go, and what to do with an answer.
pub const NAVIGATE: c_int = 0;
pub const NEW_WINDOW: c_int = 1;

pub fn c(s: &str) -> CString {
    CString::new(s.replace('\0', "")).expect("no zero in it")
}

/// Copies a string of theirs, which stays theirs.
pub unsafe fn text(p: *const c_char) -> String {
    if p.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned()
}

/// Copies a string that they gave away, and frees it.
pub unsafe fn taken(p: *mut c_char) -> String {
    unsafe {
        let s = text(p);
        g_free(p.cast());
        s
    }
}

/// `f` has the arguments that belong to the signal, and then `data`.
pub unsafe fn connect(o: Obj, signal: &str, f: Callback, data: Obj) {
    unsafe { g_signal_connect_data(o, c(signal).as_ptr(), f, data, std::ptr::null_mut(), 0) };
}

/// Does something on GTK's thread, as soon as it has time.
pub fn later(f: impl FnOnce() + Send + 'static) {
    type Job = Box<dyn FnOnce() + Send>;
    unsafe extern "C" fn run(data: Obj) -> c_int {
        let job = unsafe { Box::from_raw(data.cast::<Job>()) };
        job();
        0
    }
    let job: Box<Job> = Box::new(Box::new(f));
    unsafe { g_idle_add(run, Box::into_raw(job).cast()) };
}
