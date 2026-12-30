//! Allodial Drive as an app. The window shows the same page as a browser does, in the web view that comes with the
//! system, but the page is inside this program and nothing comes from a server. There is no port either, so no other
//! program can put itself in between.

mod folder;
mod gtk;
mod keyring;

use allodial_drive::page;
use allodial_drive::pass::Pass;
use allodial_drive::storage::Storage;
use folder::{quoted, Folder, Order};
use gtk::*;
use std::cell::RefCell;
use std::ffi::{c_char, c_int};
use std::path::PathBuf;
use std::ptr::null_mut;
use std::sync::{mpsc, Arc};
use suite_core::crypto::Key;
use suite_core::{Fail, Result};
use suite_host::server::{self, Given};

const ID: &str = "org.avilalabs.AllodialDrive";
/// The address of the page. Only this program answers to it.
const PAGE: &str = "allodial://drive/";
/// The local page of the Allodial Key app, and where it gives its answer. Nothing listens there. The window that asks
/// takes the answer before it goes anywhere.
const KEY_APP: &str = "http://127.0.0.1:47110/";
const ANSWER: &str = "http://127.0.0.1:7391/#allodial-key=";

struct App {
    app: Obj,
    window: Obj,
    view: Obj,
    /// The window that asks Allodial Key, while there is one.
    key: Obj,
    /// The second window of the page, while there is one. Slides has your notes in it.
    second: Obj,
    /// The window of a meeting, while there is one.
    meeting: Obj,
    orders: mpsc::Sender<Order>,
    host: Arc<Storage>,
    pass: Arc<Pass>,
    store: String,
    home: PathBuf,
}

thread_local! {
    static APP: RefCell<Option<App>> = const { RefCell::new(None) };
}

/// Only for a moment, since most of what GTK does can call back in here.
fn with<T>(f: impl FnOnce(&mut App) -> T) -> Option<T> {
    APP.with(|a| a.borrow_mut().as_mut().map(f))
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (home, own) = match &args[..] {
        [] => (data_folder(), true),
        [folder] if !folder.starts_with('-') => (PathBuf::from(folder), false),
        _ => {
            println!("allodial-drive-app [FOLDER]    Allodial Drive in a window. The folder has what the host stores.");
            return;
        }
    };
    unsafe {
        g_set_prgname(c(ID).as_ptr());
        g_set_application_name(c("Allodial Drive").as_ptr());
        let app = gtk_application_new(c(ID).as_ptr(), if own { 0 } else { NON_UNIQUE });
        let home = Box::into_raw(Box::new(home));
        let f = activate as unsafe extern "C" fn(Obj, Obj);
        connect(app, "activate", std::mem::transmute::<unsafe extern "C" fn(Obj, Obj), Callback>(f), home.cast());
        let code = g_application_run(app, 0, null_mut());
        // The folder's thread may be in the middle of something. That is no worse than a power failure, which it is
        // made for.
        std::process::exit(code);
    }
}

fn data_folder() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute());
    base.or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".local/share")))
        .unwrap_or_default()
        .join("allodial-drive")
}

unsafe extern "C" fn activate(app: Obj, home: Obj) {
    if let Some(w) = with(|a| a.window) {
        return unsafe { gtk_window_present(w) };
    }
    let home = unsafe { &*home.cast::<PathBuf>() };
    if let Err(e) = unsafe { begin(app, home.clone()) } {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

unsafe fn begin(app: Obj, home: PathBuf) -> Result<()> {
    if page::find("/engine.wasm").is_none_or(|e| e.body.is_empty()) {
        return Err(Fail::Disk("this program was built without its engine".into()));
    }
    let (host, name) = allodial_drive::host(&home)?;
    let host = Arc::new(Storage::open(home.clone(), Arc::new(host))?);
    let computer = std::fs::read_to_string("/proc/sys/kernel/hostname").unwrap_or_default();
    let computer = Some(computer.trim()).filter(|c| !c.is_empty()).unwrap_or("Computer").to_string();
    let (orders, theirs) = mpsc::channel();
    let folder = Folder {
        home: home.clone(),
        host: host.clone(),
        name: format!("{computer}, the folder"),
        say: Box::new(|json| later(move || tell("folder", &json))),
    };
    std::thread::spawn(move || folder.run(theirs));

    unsafe {
        let path = |p: &str| c(&home.join(p).to_string_lossy());
        let (data, cache) = (path("page"), path("page/cache"));
        let manager = webkit_website_data_manager_new(
            c("base-data-directory").as_ptr(),
            data.as_ptr(),
            c("base-cache-directory").as_ptr(),
            cache.as_ptr(),
            null_mut::<c_char>(),
        );
        let context = webkit_web_context_new_with_website_data_manager(manager);
        // What reads your files, pictures and PDFs among them, is locked up by itself.
        webkit_web_context_set_sandbox_enabled(context, 1);
        let scheme = c("allodial");
        webkit_web_context_register_uri_scheme(context, scheme.as_ptr(), ask, null_mut(), null_mut());
        let security = webkit_web_context_get_security_manager(context);
        webkit_security_manager_register_uri_scheme_as_secure(security, scheme.as_ptr());
        webkit_security_manager_register_uri_scheme_as_cors_enabled(security, scheme.as_ptr());
        type Two = unsafe extern "C" fn(Obj, Obj, Obj);
        connect(context, "download-started", std::mem::transmute::<Two, Callback>(download), null_mut());

        let view = webkit_web_view_new_with_context(context);
        let messages = webkit_web_view_get_user_content_manager(view);
        connect(messages, "script-message-received::drive", std::mem::transmute::<Two, Callback>(heard), null_mut());
        webkit_user_content_manager_register_script_message_handler(messages, c("drive").as_ptr());
        type Decide = unsafe extern "C" fn(Obj, Obj, c_int, Obj) -> c_int;
        connect(view, "decide-policy", std::mem::transmute::<Decide, Callback>(decide), null_mut());
        type Asks = unsafe extern "C" fn(Obj, Obj, Obj) -> c_int;
        connect(view, "permission-request", std::mem::transmute::<Asks, Callback>(allow), null_mut());
        // A picture that WebKit draws itself, so that no test films anybody.
        #[cfg(feature = "tried")]
        webkit_settings_set_enable_mock_capture_devices(webkit_web_view_get_settings(view), 1);
        #[cfg(feature = "tried")]
        type Prints = unsafe extern "C" fn(Obj, Obj, Obj) -> c_int;
        #[cfg(feature = "tried")]
        connect(view, "print", std::mem::transmute::<Prints, Callback>(no_paper), null_mut());
        type Menu = unsafe extern "C" fn(Obj, Obj, Obj, Obj, Obj) -> c_int;
        connect(view, "context-menu", std::mem::transmute::<Menu, Callback>(menu), null_mut());
        type End = unsafe extern "C" fn(Obj, c_int, Obj);
        connect(view, "web-process-terminated", std::mem::transmute::<End, Callback>(ended), null_mut());
        type One = unsafe extern "C" fn(Obj, Obj);
        connect(view, "close", std::mem::transmute::<One, Callback>(closed), null_mut());
        type Create = unsafe extern "C" fn(Obj, Obj, Obj) -> Obj;
        connect(view, "create", std::mem::transmute::<Create, Callback>(second), null_mut());

        let window = gtk_application_window_new(app);
        gtk_window_set_title(window, c("Allodial Drive").as_ptr());
        gtk_window_set_icon_name(window, c(ID).as_ptr());
        gtk_window_set_default_size(window, 1200, 780);
        type Delete = unsafe extern "C" fn(Obj, Obj, Obj) -> c_int;
        connect(window, "delete-event", std::mem::transmute::<Delete, Callback>(closing), null_mut());
        connect(window, "configure-event", std::mem::transmute::<Delete, Callback>(moved), null_mut());
        gtk_container_add(window, view);
        let store = format!("{}\napp\n{computer}", name.trim());
        APP.set(Some(App {
            app,
            window,
            view,
            key: null_mut(),
            second: null_mut(),
            meeting: null_mut(),
            orders,
            host,
            pass: Arc::default(),
            store,
            home,
        }));
        gtk_widget_show_all(window);
        webkit_web_view_load_uri(view, c(PAGE).as_ptr());
    }
    #[cfg(feature = "tried")]
    std::thread::spawn(tried);
    Ok(())
}

/// The page stands still until somebody closes the window for printing, and in a test nobody can. So there it never
/// opens, and nothing is printed.
#[cfg(feature = "tried")]
unsafe extern "C" fn no_paper(_: Obj, _: Obj, _: Obj) -> c_int {
    1
}

#[cfg(feature = "tried")]
fn tried() {
    for line in std::io::stdin().lines().map_while(std::result::Result::ok) {
        later(move || {
            let js = format!(
                "(async()=>{{let r;try{{r=await({line})}}catch(e){{r='ERR '+e}}\
                 webkit.messageHandlers.drive.postMessage('print '+JSON.stringify(r??null))}})()"
            );
            run(&js);
        });
    }
}

// ---- what the page asks for --------------------------------------------------------------------------------------

/// A request from the page or its worker. The page's files are here at once, and the rest is the host's.
unsafe extern "C" fn ask(request: Obj, _: Obj) {
    let (uri, method) = unsafe {
        (text(webkit_uri_scheme_request_get_uri(request)), text(webkit_uri_scheme_request_get_http_method(request)))
    };
    let path = uri.strip_prefix(PAGE.trim_end_matches('/')).unwrap_or_default();
    let path = path.split(['?', '#']).next().unwrap_or_default();
    let nothing = || Given { kind: "text/plain", rules: "default-src 'none'", body: b"there is nothing here".to_vec() };
    if path == "/lock" {
        return unsafe { give_lock(request) };
    }
    if method != "POST" || !["/", "/mail", "/server"].contains(&path) {
        let given = match path {
            "/store" => with(|a| page::store(&a.store)),
            _ => page::find(path),
        };
        let status = if given.is_some() { 200 } else { 404 };
        return unsafe { answer(request, status, given.unwrap_or_else(nothing)) };
    }
    let body = unsafe { read_all(webkit_uri_scheme_request_get_http_body(request)) };
    let Some((host, pass)) = with(|a| (a.host.clone(), a.pass.clone())) else { return };
    let path = path.to_string();
    let request = unsafe { g_object_ref(request) } as usize;
    std::thread::spawn(move || {
        // The page's own address only exists in here, so nobody else can ask for any of this.
        let beside = match &path[..] {
            "/mail" => Some(pass.answer(&body)), // bytes for a mail provider
            "/server" => Some((host.beside().answer)(&body)),
            _ => None,
        };
        let (status, body) = match beside {
            Some(Ok(b)) => (200, b),
            Some(Err(why)) => (409, why.into_bytes()),
            None => {
                let (status, body) = server::reply(&body, &*host);
                (status[..3].parse().expect("a number first"), body)
            }
        };
        later(move || unsafe {
            answer(request as Obj, status, Given { kind: "application/octet-stream", body, ..nothing() });
            g_object_unref(request as Obj);
        });
    });
}

/// What the page seals its notes under. It is empty if there is no keyring, and then the page keeps no key.
unsafe fn give_lock(request: Obj) {
    let Some(home) = with(|a| a.home.clone()) else { return };
    let request = unsafe { g_object_ref(request) } as usize;
    std::thread::spawn(move || {
        let fresh = || {
            let mut b = [0; 32];
            std::fs::File::open("/dev/urandom").and_then(|mut f| std::io::Read::read_exact(&mut f, &mut b)).ok()?;
            Some(b)
        };
        let body = keyring::lock(&home, fresh).map(|k| k.to_vec()).unwrap_or_default();
        later(move || unsafe {
            answer(request as Obj, 200, Given { kind: "application/octet-stream", rules: "default-src 'none'", body });
            g_object_unref(request as Obj);
        });
    });
}

unsafe fn read_all(stream: Obj) -> Vec<u8> {
    let mut all = Vec::new();
    if stream.is_null() {
        return all;
    }
    let mut some = vec![0; 256 * 1024];
    loop {
        let mut n = 0;
        let ok =
            unsafe { g_input_stream_read_all(stream, some.as_mut_ptr(), some.len(), &mut n, null_mut(), null_mut()) };
        all.extend_from_slice(&some[..n]);
        if ok == 0 || n < some.len() || all.len() > server::LARGEST {
            unsafe { g_object_unref(stream) };
            return all;
        }
    }
}

unsafe fn answer(request: Obj, status: u32, g: Given) {
    unsafe {
        let copy = g_memdup2(g.body.as_ptr().cast(), g.body.len());
        let stream = g_memory_input_stream_new_from_data(copy, g.body.len() as isize, Some(g_free));
        let response = webkit_uri_scheme_response_new(stream, g.body.len() as i64);
        let headers = soup_message_headers_new(RESPONSE);
        for (name, value) in [
            ("Content-Type", g.kind),
            ("Content-Security-Policy", g.rules),
            ("X-Content-Type-Options", "nosniff"),
            ("Referrer-Policy", "no-referrer"),
            ("Cache-Control", "no-store"),
        ] {
            soup_message_headers_append(headers, c(name).as_ptr(), c(value).as_ptr());
        }
        webkit_uri_scheme_response_set_status(response, status, null_mut());
        webkit_uri_scheme_response_set_http_headers(response, headers); // takes them
        let kind = g.kind.split(';').next().unwrap_or(g.kind);
        webkit_uri_scheme_response_set_content_type(response, c(kind).as_ptr());
        webkit_uri_scheme_request_finish_with_response(request, response);
        g_object_unref(response);
        g_object_unref(stream);
    }
}

/// The page says something to the app: a word, and sometimes more behind it.
unsafe extern "C" fn heard(_: Obj, result: Obj, _: Obj) {
    let said = unsafe { taken(jsc_value_to_string(webkit_javascript_result_get_js_value(result))) };
    let (what, more) = said.split_once(' ').unwrap_or((&said, ""));
    let order = |o| drop(with(|a| a.orders.send(o)));
    match what {
        "folder" => {
            if let (Some(roots), Some(at)) = (keys(more), unsafe { choose() }) {
                order(Order::Keep(at, roots));
            }
        }
        "keys" => {
            if let Some(roots) = keys(more) {
                order(Order::Keys(roots));
            }
        }
        "stop" => order(Order::Stop),
        "hello" => order(Order::Hello),
        "show" => {
            use std::os::unix::ffi::OsStringExt;
            let at = with(|a| std::fs::read(a.home.join("folder")).ok()).flatten();
            if let Some(at) = at.map(|b| PathBuf::from(std::ffi::OsString::from_vec(b))) {
                unsafe { open_outside(&uri_of(&at.to_string_lossy())) };
            }
        }
        "ask" if more.starts_with(KEY_APP) => unsafe { ask_key(more) },
        "close" => unsafe { gently_close() },
        #[cfg(feature = "tried")]
        "inkey" => {
            with(|a| a.key).filter(|k| !k.is_null()).map_or((), |k| unsafe { run_in(gtk_bin_get_child(k), more) })
        }
        #[cfg(feature = "tried")]
        "print" => println!("{more}"),
        _ => {}
    }
}

fn keys(hex: &str) -> Option<Vec<Key>> {
    let bytes: Option<Vec<u8>> =
        hex.as_bytes().chunks(2).map(|c| u8::from_str_radix(std::str::from_utf8(c).ok()?, 16).ok()).collect();
    let bytes = bytes?;
    let (keys, rest) = bytes.as_chunks::<32>();
    (!keys.is_empty() && rest.is_empty()).then(|| keys.to_vec())
}

/// Calls the page. `json` goes into the call as it is.
fn tell(what: &str, json: &str) {
    run(&format!("window.fromDesktop?.({}, {json})", quoted(what)));
}

fn run(script: &str) {
    if let Some(view) = with(|a| a.view) {
        unsafe { run_in(view, script) };
    }
}

unsafe fn run_in(view: Obj, script: &str) {
    let call = c(script);
    unsafe {
        webkit_web_view_evaluate_javascript(
            view,
            call.as_ptr(),
            -1,
            null_mut(),
            null_mut(),
            null_mut(),
            null_mut(),
            null_mut(),
        )
    };
}

unsafe fn choose() -> Option<PathBuf> {
    #[cfg(feature = "tried")]
    if let Some(at) = std::env::var_os("CHOOSE") {
        return Some(at.into());
    }
    let window = with(|a| a.window)?;
    unsafe {
        let (title, accept) = (c("Which folder should have a copy?"), c("Use this folder"));
        let d = gtk_file_chooser_native_new(title.as_ptr(), window, SELECT_FOLDER, accept.as_ptr(), null_mut());
        gtk_file_chooser_set_create_folders(d, 1);
        let path = (gtk_native_dialog_run(d) == ACCEPT).then(|| taken(gtk_file_chooser_get_filename(d)));
        g_object_unref(d);
        path.filter(|p| !p.is_empty()).map(PathBuf::from)
    }
}

fn uri_of(path: &str) -> String {
    unsafe { taken(g_filename_to_uri(c(path).as_ptr(), null_mut(), null_mut())) }
}

unsafe fn open_outside(uri: &str) {
    let window = with(|a| a.window).unwrap_or(null_mut());
    unsafe { gtk_show_uri_on_window(window, c(uri).as_ptr(), 0, null_mut()) };
}

// ---- where the page may go ---------------------------------------------------------------------------------------

unsafe fn goes_to(decision: Obj) -> String {
    unsafe {
        let action = webkit_navigation_policy_decision_get_navigation_action(decision);
        text(webkit_uri_request_get_uri(webkit_navigation_action_get_request(action)))
    }
}

/// The window stays with its page. If you click on a link to somewhere else it opens in your browser, and one to
/// Allodial Key in a small window of its own.
unsafe extern "C" fn decide(_: Obj, decision: Obj, kind: c_int, _: Obj) -> c_int {
    if kind != NAVIGATE && kind != NEW_WINDOW {
        return 0;
    }
    let uri = unsafe { goes_to(decision) };
    if kind == NAVIGATE && [PAGE, "blob:allodial://drive/", "about:"].iter().any(|own| uri.starts_with(own)) {
        return 0;
    }
    let clicked = unsafe {
        webkit_policy_decision_ignore(decision);
        webkit_navigation_action_is_user_gesture(webkit_navigation_policy_decision_get_navigation_action(decision))
    };
    if clicked == 0 {
        return 1;
    }
    if uri.starts_with(KEY_APP) {
        unsafe { ask_key(&uri) };
    } else if uri.starts_with("https://") || uri.starts_with("http://") || uri.starts_with("mailto:") {
        unsafe { open_outside(&uri) };
    }
    1
}

/// Whether this is the address of the page for meetings.
fn meets(uri: &str) -> bool {
    uri.strip_prefix(PAGE)
        .and_then(|p| p.split_once('/'))
        .is_some_and(|(v, p)| v.starts_with("version-") && p == "meet/")
}

/// Our own page may use the camera, to read a code from the screen of another device, and that of a meeting also the sound and
/// the picture of the screen, which the system asks about by itself. Everything else that a page can ask for is refused.
unsafe extern "C" fn allow(view: Obj, request: Obj, _: Obj) -> c_int {
    unsafe {
        let ours = text(webkit_web_view_get_uri(view)).starts_with(PAGE);
        let media = g_type_check_instance_is_a(request, webkit_user_media_permission_request_get_type()) != 0;
        let films = || {
            webkit_user_media_permission_is_for_video_device(request) != 0
                && webkit_user_media_permission_is_for_audio_device(request) == 0
                && webkit_user_media_permission_is_for_display_device(request) == 0
        };
        if ours && media && (meets(&text(webkit_web_view_get_uri(view))) || films()) {
            webkit_permission_request_allow(request);
        } else {
            webkit_permission_request_deny(request);
        }
    }
    1
}

/// Tests ask one of their own, since the usual port may be somebody's real app.
fn key_app() -> String {
    #[cfg(feature = "tried")]
    return format!("http://127.0.0.1:{}/", std::env::var("KEY_PORT").expect("which app to ask"));
    #[cfg(not(feature = "tried"))]
    KEY_APP.into()
}

unsafe fn ask_key(uri: &str) {
    let uri = uri.replacen(KEY_APP, &key_app(), 1);
    let Some((parent, old)) = with(|a| (a.window, std::mem::replace(&mut a.key, null_mut()))) else { return };
    unsafe {
        if !old.is_null() {
            gtk_widget_destroy(old);
        }
        let context = webkit_web_context_new_ephemeral();
        webkit_web_context_set_sandbox_enabled(context, 1);
        let view = webkit_web_view_new_with_context(context);
        g_object_unref(context);
        type Decide = unsafe extern "C" fn(Obj, Obj, c_int, Obj) -> c_int;
        connect(view, "decide-policy", std::mem::transmute::<Decide, Callback>(decide_key), null_mut());
        type Failed = unsafe extern "C" fn(Obj, c_int, *const c_char, Obj, Obj) -> c_int;
        connect(view, "load-failed", std::mem::transmute::<Failed, Callback>(no_key), null_mut());
        let window = gtk_window_new(0);
        gtk_window_set_title(window, c("Allodial Key").as_ptr());
        gtk_window_set_default_size(window, 620, 440);
        gtk_window_set_transient_for(window, parent);
        type One = unsafe extern "C" fn(Obj, Obj);
        connect(window, "destroy", std::mem::transmute::<One, Callback>(key_gone), null_mut());
        gtk_container_add(window, view);
        with(|a| a.key = window);
        gtk_widget_show_all(window);
        webkit_web_view_load_uri(view, c(&uri).as_ptr());
    }
}

unsafe extern "C" fn decide_key(_: Obj, decision: Obj, kind: c_int, _: Obj) -> c_int {
    if kind != NAVIGATE && kind != NEW_WINDOW {
        return 0;
    }
    let uri = unsafe { goes_to(decision) };
    if kind == NAVIGATE && uri.starts_with(&key_app()) {
        return 0;
    }
    unsafe { webkit_policy_decision_ignore(decision) };
    if let Some(hex) = uri.strip_prefix(ANSWER) {
        tell("answer", &quoted(hex));
        close_key();
    }
    1
}

/// Most likely the app isn't running. The page says what to do then.
unsafe extern "C" fn no_key(_: Obj, _: c_int, _: *const c_char, _: Obj, _: Obj) -> c_int {
    if with(|a| !a.key.is_null()) == Some(true) {
        close_key();
        tell("nokey", "null");
    }
    1
}

/// Not right here, since the window's own view is what called.
fn close_key() {
    later(|| {
        if let Some(w) = with(|a| std::mem::replace(&mut a.key, null_mut())).filter(|w| !w.is_null()) {
            unsafe { gtk_widget_destroy(w) };
        }
    });
}

unsafe extern "C" fn key_gone(window: Obj, _: Obj) {
    with(|a| {
        if a.key == window {
            a.key = null_mut();
        }
    });
}

// ---- a second window ---------------------------------------------------------------------------------------------

/// The page opens an empty window and writes into it. It has to be related to the first one, or the page couldn't reach it.
unsafe extern "C" fn second(view: Obj, action: Obj, _: Obj) -> Obj {
    let uri = unsafe { text(webkit_uri_request_get_uri(webkit_navigation_action_get_request(action))) };
    if meets(&uri) {
        return unsafe { meeting(view) };
    }
    if !matches!(&uri[..], "" | "about:blank") || with(|a| a.second.is_null()) != Some(true) {
        return null_mut();
    }
    unsafe {
        let child = webkit_web_view_new_with_related_view(view);
        let window = gtk_window_new(0);
        gtk_window_set_title(window, c("Your notes").as_ptr());
        gtk_window_set_icon_name(window, c(ID).as_ptr());
        gtk_window_set_default_size(window, 1040, 720);
        gtk_container_add(window, child);
        type Decide = unsafe extern "C" fn(Obj, Obj, c_int, Obj) -> c_int;
        connect(child, "decide-policy", std::mem::transmute::<Decide, Callback>(stay), null_mut());
        type One = unsafe extern "C" fn(Obj, Obj);
        connect(child, "ready-to-show", std::mem::transmute::<One, Callback>(second_ready), null_mut());
        connect(child, "close", std::mem::transmute::<One, Callback>(second_over), null_mut());
        connect(window, "destroy", std::mem::transmute::<One, Callback>(second_gone), null_mut());
        type Moved = unsafe extern "C" fn(Obj, Obj, Obj) -> c_int;
        connect(window, "configure-event", std::mem::transmute::<Moved, Callback>(moved), null_mut());
        with(|a| a.second = window);
        child
    }
}

/// A meeting. It has the page that is inside of this program, and gets from the first window what it needs.
unsafe fn meeting(view: Obj) -> Obj {
    if let Some(w) = with(|a| a.meeting).filter(|w| !w.is_null()) {
        unsafe { gtk_window_present(w) };
        return null_mut();
    }
    unsafe {
        let child = webkit_web_view_new_with_related_view(view);
        let window = gtk_window_new(0);
        gtk_window_set_title(window, c("Meeting").as_ptr());
        gtk_window_set_icon_name(window, c(ID).as_ptr());
        gtk_window_set_default_size(window, 1100, 720);
        gtk_container_add(window, child);
        type Decide = unsafe extern "C" fn(Obj, Obj, c_int, Obj) -> c_int;
        connect(child, "decide-policy", std::mem::transmute::<Decide, Callback>(stay_there), null_mut());
        type Asks = unsafe extern "C" fn(Obj, Obj, Obj) -> c_int;
        connect(child, "permission-request", std::mem::transmute::<Asks, Callback>(allow), null_mut());
        type One = unsafe extern "C" fn(Obj, Obj);
        connect(child, "ready-to-show", std::mem::transmute::<One, Callback>(meeting_ready), null_mut());
        connect(child, "close", std::mem::transmute::<One, Callback>(meeting_over), null_mut());
        connect(window, "destroy", std::mem::transmute::<One, Callback>(meeting_gone), null_mut());
        with(|a| a.meeting = window);
        child
    }
}

unsafe extern "C" fn stay_there(_: Obj, decision: Obj, kind: c_int, _: Obj) -> c_int {
    if kind != NAVIGATE && kind != NEW_WINDOW || kind == NAVIGATE && meets(&unsafe { goes_to(decision) }) {
        return 0;
    }
    unsafe { webkit_policy_decision_ignore(decision) };
    1
}

unsafe extern "C" fn meeting_ready(_: Obj, _: Obj) {
    if let Some(w) = with(|a| a.meeting).filter(|w| !w.is_null()) {
        unsafe { gtk_widget_show_all(w) };
    }
}

unsafe extern "C" fn meeting_over(_: Obj, _: Obj) {
    later(|| {
        if let Some(w) = with(|a| a.meeting).filter(|w| !w.is_null()) {
            unsafe { gtk_widget_destroy(w) };
        }
    });
}

unsafe extern "C" fn meeting_gone(window: Obj, _: Obj) {
    with(|a| {
        if a.meeting == window {
            a.meeting = null_mut();
        }
    });
}

/// Nothing is ever loaded into it.
unsafe extern "C" fn stay(_: Obj, decision: Obj, kind: c_int, _: Obj) -> c_int {
    if kind != NAVIGATE && kind != NEW_WINDOW || kind == NAVIGATE && unsafe { goes_to(decision) }.starts_with("about:")
    {
        return 0;
    }
    unsafe { webkit_policy_decision_ignore(decision) };
    1
}

unsafe extern "C" fn second_ready(_: Obj, _: Obj) {
    if let Some(w) = with(|a| a.second).filter(|w| !w.is_null()) {
        unsafe { gtk_widget_show_all(w) };
        screens();
    }
}

/// Not right here, since the window's own view is what called.
unsafe extern "C" fn second_over(_: Obj, _: Obj) {
    later(|| {
        if let Some(w) = with(|a| a.second).filter(|w| !w.is_null()) {
            unsafe { gtk_widget_destroy(w) };
        }
    });
}

unsafe extern "C" fn second_gone(window: Obj, _: Obj) {
    with(|a| {
        if a.second == window {
            a.second = null_mut();
        }
    });
}

unsafe extern "C" fn moved(_: Obj, _: Obj, _: Obj) -> c_int {
    later(screens);
    0
}

/// Tells the page if its two windows are on different screens, since only then nobody else sees the second one.
fn screens() {
    let Some((one, two)) = with(|a| (a.window, a.second)).filter(|w| !w.1.is_null()) else { return };
    let on = |w: Obj| unsafe {
        let inner = gtk_widget_get_window(w);
        if inner.is_null() {
            return null_mut();
        }
        gdk_display_get_monitor_at_window(gtk_widget_get_display(w), inner)
    };
    let (one, two) = (on(one), on(two));
    run(&format!("Slides.apart = {}", !one.is_null() && !two.is_null() && one != two));
}

// ---- downloads and the window ------------------------------------------------------------------------------------

unsafe extern "C" fn download(_: Obj, download: Obj, _: Obj) {
    type Where = unsafe extern "C" fn(Obj, *const c_char, Obj) -> c_int;
    type One = unsafe extern "C" fn(Obj, Obj);
    unsafe {
        connect(download, "decide-destination", std::mem::transmute::<Where, Callback>(put_it), null_mut());
        connect(download, "finished", std::mem::transmute::<One, Callback>(put), null_mut());
    }
}

/// Into the folder for downloads, under a name that isn't taken.
unsafe extern "C" fn put_it(download: Obj, name: *const c_char, _: Obj) -> c_int {
    let (name, folder) = unsafe { (text(name), text(g_get_user_special_dir(DOWNLOADS))) };
    let name = name.rsplit('/').next().unwrap_or_default().trim_start_matches('.');
    let name = if name.is_empty() { "Download" } else { name };
    let folder = if folder.is_empty() { std::env::temp_dir() } else { folder.into() };
    let _ = std::fs::create_dir_all(&folder);
    let (stem, end) = match name.rfind('.') {
        Some(i) if i > 0 => name.split_at(i),
        _ => (name, ""),
    };
    let free = (0..).map(|n| if n == 0 { name.to_string() } else { format!("{stem} ({n}){end}") });
    let path = free.map(|n| folder.join(n)).find(|p| p.symlink_metadata().is_err()).expect("one is free");
    unsafe { webkit_download_set_destination(download, c(&uri_of(&path.to_string_lossy())).as_ptr()) };
    1
}

unsafe extern "C" fn put(_: Obj, _: Obj) {
    tell("saved", "null");
}

/// The page has menus of its own. That of the system is only good for text that is being written.
unsafe extern "C" fn menu(_: Obj, _: Obj, _: Obj, hit: Obj, _: Obj) -> c_int {
    (unsafe { webkit_hit_test_result_context_is_editable(hit) } == 0) as c_int
}

unsafe extern "C" fn ended(view: Obj, _: c_int, _: Obj) {
    unsafe { webkit_web_view_load_uri(view, c(PAGE).as_ptr()) };
}

unsafe extern "C" fn closing(_: Obj, _: Obj, _: Obj) -> c_int {
    unsafe { gently_close() };
    1
}

/// The page may ask first, if something is still being added.
unsafe fn gently_close() {
    if let Some(view) = with(|a| a.view) {
        unsafe { webkit_web_view_try_close(view) };
    }
}

unsafe extern "C" fn closed(_: Obj, _: Obj) {
    if let Some(app) = with(|a| a.app) {
        unsafe { g_application_quit(app) };
    }
}
