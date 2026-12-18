//! X11/XWayland child widget, hosted by the same executable in a separate
//! process. The desktop app (including the updater) can run without WebKitGTK.
use super::page;
use serde_json::Value;
use std::{
    ffi::{c_char, c_ulong, c_void, CStr, CString},
    io::{self, BufRead, Write},
    ptr::{null, null_mut},
    sync::mpsc::{self, Receiver, TryRecvError},
};

type Ptr = *mut c_void;
type Str = *const c_char;

// Distinct errors are sent over the existing JSON pipe; stderr may include
// loader diagnostics but is never interpreted as a playback command.
#[derive(Debug)]
struct Failure(i32, String);
fn incompatible(e: impl ToString) -> Failure {
    Failure(-43, e.to_string())
}
fn bounds(e: impl ToString) -> Failure {
    Failure(-44, e.to_string())
}
fn parent_error() -> Failure {
    Failure(-46, "Cannot attach the video to the Sonexo window".into())
}
fn report_error(code: i32) {
    let _ = writeln!(
        io::stdout().lock(),
        "{}",
        serde_json::json!({"event":"error","code":code})
    );
}

// All calls and callbacks run on GTK's main thread in the isolated helper.
// GTK3 and GTK4 use different ABIs even for functions with the same name.
macro_rules! bindings {
    ($api:ident, $($name:ident($($param:ty),*) $(-> $out:ty)?;)+) => {
        #[allow(non_snake_case)] // Xlib symbols
        struct $api { $($name: unsafe extern "C" fn($($param),*) $(-> $out)?,)+ }
        impl $api {
            unsafe fn load(lib: &libloading::Library) -> Result<Self, Failure> {
                Ok(Self { $($name: *lib.get(stringify!($name).as_bytes()).map_err(incompatible)?,)+ })
            }
        }
    }
}
bindings! { Api,
    gdk_set_allowed_backends(Str);
    gtk_window_set_default_size(Ptr,i32,i32);
    gtk_widget_realize(Ptr);
    gtk_widget_get_display(Ptr) -> Ptr;
    gtk_widget_set_visible(Ptr,i32);
    gtk_widget_queue_draw(Ptr);
    gdk_x11_display_get_xdisplay(Ptr) -> Ptr;
    gdk_x11_display_error_trap_push(Ptr);
    gdk_x11_display_error_trap_pop(Ptr) -> i32;
    XReparentWindow(Ptr,c_ulong,c_ulong,i32,i32) -> i32;
    XMoveResizeWindow(Ptr,c_ulong,i32,i32,u32,u32) -> i32;
    g_main_loop_new(Ptr,i32) -> Ptr;
    g_main_loop_run(Ptr);
    g_main_loop_quit(Ptr);
    g_signal_connect_data(Ptr,Str,*const (),Ptr,Ptr,i32) -> c_ulong;
    g_timeout_add(u32,unsafe extern "C" fn(Ptr) -> i32,Ptr) -> u32;
    g_object_unref(Ptr);
    g_free(Ptr);
    webkit_web_view_get_settings(Ptr) -> Ptr;
    webkit_settings_set_media_playback_allows_inline(Ptr,i32);
    webkit_settings_set_media_playback_requires_user_gesture(Ptr,i32);
    webkit_settings_set_enable_fullscreen(Ptr,i32);
    webkit_web_view_get_user_content_manager(Ptr) -> Ptr;
    webkit_web_view_load_html(Ptr,Str,Str);
    webkit_web_view_evaluate_javascript(Ptr,Str,isize,Str,Str,Ptr,Ptr,Ptr);
    jsc_value_is_string(Ptr) -> i32;
    jsc_value_to_string(Ptr) -> *mut c_char;
    webkit_navigation_policy_decision_get_navigation_action(Ptr) -> Ptr;
    webkit_navigation_action_get_request(Ptr) -> Ptr;
    webkit_uri_request_get_uri(Ptr) -> Str;
    webkit_policy_decision_ignore(Ptr);
}
bindings! { Gtk3,
    gtk_init_check(Ptr,Ptr) -> i32;
    gtk_window_new(i32) -> Ptr;
    gtk_window_move(Ptr,i32,i32);
    gtk_window_resize(Ptr,i32,i32);
    gtk_container_add(Ptr,Ptr);
    gtk_widget_get_window(Ptr) -> Ptr;
    gtk_widget_destroy(Ptr);
    gdk_x11_window_get_xid(Ptr) -> c_ulong;
    webkit_web_context_new_ephemeral() -> Ptr;
    webkit_web_view_new_with_context(Ptr) -> Ptr;
    webkit_user_content_manager_register_script_message_handler(Ptr,Str) -> i32;
    webkit_javascript_result_get_js_value(Ptr) -> Ptr;
}
bindings! { Gtk4,
    gtk_init_check() -> i32;
    gtk_window_new() -> Ptr;
    gtk_window_set_decorated(Ptr,i32);
    gtk_window_set_child(Ptr,Ptr);
    gtk_native_get_surface(Ptr) -> Ptr;
    gtk_window_destroy(Ptr);
    gdk_x11_surface_get_xid(Ptr) -> c_ulong;
    webkit_network_session_new_ephemeral() -> Ptr;
    webkit_web_view_get_type() -> usize;
    webkit_user_content_manager_register_script_message_handler(Ptr,Str,Str) -> i32;
}

type NewObject = unsafe extern "C" fn(usize, Str, ...) -> Ptr;
enum Toolkit {
    Three(Gtk3),
    Four(Gtk4, NewObject),
}

impl Toolkit {
    // Once loaded, never unload or mix GTK versions. GLib registers types
    // globally and WebKit's exit callbacks rely on the original libraries.
    unsafe fn connect() -> Result<(Api, Self), Failure> {
        let mut unavailable = Failure(-41, "WebKitGTK is not installed".into());
        for (name, gtk4) in [
            ("libwebkit2gtk-4.1.so.0", false),
            ("libwebkitgtk-6.0.so.4", true),
            ("libwebkit2gtk-4.0.so.37", false),
        ] {
            let lib = match libloading::Library::new(name) {
                Ok(library) => Box::leak(Box::new(library)),
                Err(err) => {
                    let reason = err.to_string();
                    if !reason.starts_with(name) {
                        unavailable = incompatible(reason);
                    }
                    continue;
                }
            };
            let api = Api::load(lib)?;
            let toolkit = if gtk4 {
                Self::Four(
                    Gtk4::load(lib)?,
                    *lib.get(b"g_object_new").map_err(incompatible)?,
                )
            } else {
                Self::Three(Gtk3::load(lib)?)
            };
            (api.gdk_set_allowed_backends)(c"x11".as_ptr());
            let initialized = match &toolkit {
                Self::Three(gtk) => (gtk.gtk_init_check)(null_mut(), null_mut()),
                Self::Four(gtk, _) => (gtk.gtk_init_check)(),
            };
            if initialized == 0 {
                return Err(Failure(-42, "GTK could not connect to X11".into()));
            }
            return Ok((api, toolkit));
        }
        Err(unavailable)
    }

    unsafe fn widgets(&self, api: &Api) -> (Ptr, Ptr) {
        match self {
            Self::Three(gtk) => {
                let window = (gtk.gtk_window_new)(1); // GTK_WINDOW_POPUP
                let context = (gtk.webkit_web_context_new_ephemeral)();
                let view = (gtk.webkit_web_view_new_with_context)(context);
                (api.g_object_unref)(context);
                (gtk.gtk_container_add)(window, view);
                (api.gtk_widget_set_visible)(view, 1);
                (window, view)
            }
            Self::Four(gtk, new) => {
                let window = (gtk.gtk_window_new)();
                (gtk.gtk_window_set_decorated)(window, 0);
                let session = (gtk.webkit_network_session_new_ephemeral)();
                let view = new(
                    (gtk.webkit_web_view_get_type)(),
                    c"network-session".as_ptr(),
                    session,
                    null::<c_char>(),
                );
                (api.g_object_unref)(session);
                (gtk.gtk_window_set_child)(window, view);
                (window, view)
            }
        }
    }

    unsafe fn register(&self, manager: Ptr) -> i32 {
        let name = c"sonexo".as_ptr();
        match self {
            Self::Three(gtk) => {
                (gtk.webkit_user_content_manager_register_script_message_handler)(manager, name)
            }
            Self::Four(gtk, _) => {
                (gtk.webkit_user_content_manager_register_script_message_handler)(
                    manager,
                    name,
                    null(),
                )
            }
        }
    }
}

pub(crate) fn probe() -> i32 {
    // SAFETY: invoked once on the main thread of a dedicated diagnostic
    // process. No widgets, network sessions or web content are created.
    unsafe { Toolkit::connect() }.map_or_else(|e| e.0, |_| 0)
}

struct Player {
    api: Api,
    toolkit: Toolkit,
    main_loop: Ptr,
    window: Ptr,
    view: Ptr,
    commands: Receiver<Value>,
    key: String,
}

// WebKitGTK exposes the message handler to every frame and does not say
// which frame posted. Only the host document knows this per-process key,
// so cross-origin frames (the embed and its ads) cannot forge events.
fn new_key() -> Result<String, Failure> {
    let mut bytes = [0u8; 16];
    ring::rand::SecureRandom::fill(&ring::rand::SystemRandom::new(), &mut bytes)
        .map_err(|_| bounds("Random key unavailable"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn keyed(html: &str, key: &str) -> String {
    html.replace(
        "JSON.stringify({...data, serial})",
        &format!("JSON.stringify({{...data, serial, key: '{key}'}})"),
    )
    .replace(
        r#"'{"event":"error","code":2}'"#,
        &format!(r#"'{{"event":"error","code":2,"key":"{key}"}}'"#),
    )
}

fn accept(raw: &[u8], key: &str) -> Option<Value> {
    if raw.len() > 1024 {
        return None;
    }
    let Ok(Value::Object(mut event)) = serde_json::from_slice(raw) else {
        return None;
    };
    (event.remove("key")? == key).then_some(Value::Object(event))
}

impl Player {
    unsafe fn quit(&self) {
        (self.api.g_main_loop_quit)(self.main_loop);
    }

    unsafe fn show(
        &self,
        parent: Option<c_ulong>,
        (x, y, w, h): (i32, i32, i32, i32),
    ) -> Result<(), Failure> {
        let window = self.window;
        let api = &self.api;
        (api.gtk_window_set_default_size)(window, w, h);
        if let Toolkit::Three(gtk) = &self.toolkit {
            (gtk.gtk_window_move)(window, x, y);
            (gtk.gtk_window_resize)(window, w, h);
        }
        (api.gtk_widget_realize)(window);
        let gdk = (api.gtk_widget_get_display)(window);
        let display = (api.gdk_x11_display_get_xdisplay)(gdk);
        let xid = match &self.toolkit {
            Toolkit::Three(gtk) => {
                (gtk.gdk_x11_window_get_xid)((gtk.gtk_widget_get_window)(window))
            }
            Toolkit::Four(gtk, _) => {
                (gtk.gdk_x11_surface_get_xid)((gtk.gtk_native_get_surface)(window))
            }
        };
        if xid == 0 || display.is_null() {
            return Err(parent_error());
        }
        // Attach on GDK's connection before the very first map. Verify the
        // parent is valid before making anything visible, including on Niri.
        (api.gdk_x11_display_error_trap_push)(gdk);
        if let Some(parent) = parent {
            (api.XReparentWindow)(display, xid, parent, x, y);
        }
        (api.XMoveResizeWindow)(display, xid, x, y, w as u32, h as u32);
        if (api.gdk_x11_display_error_trap_pop)(gdk) != 0 {
            return Err(parent_error());
        }
        (api.gtk_widget_set_visible)(window, 1);
        // A reparented XWayland child may never get its first expose,
        // especially after a size change or a hidden transport reappears.
        (api.gtk_widget_queue_draw)(self.view);
        Ok(())
    }
}

fn rect(v: &Value) -> Option<(i32, i32, i32, i32)> {
    let field = |k: &str, min| {
        let n = v[k].as_i64()?;
        (min..=32767).contains(&n).then_some(n as i32)
    };
    Some((
        field("x", 0)?,
        field("y", 0)?,
        field("width", 200)?,
        field("height", 200)?,
    ))
}

fn allowed(uri: &[u8]) -> bool {
    uri == page::BASE.as_bytes()
        || uri == b"about:blank"
        || uri.starts_with(b"https://www.youtube.com/embed/")
        || uri.starts_with(b"https://www.youtube-nocookie.com/embed/")
}

// Only the initial host and official embedded player may navigate in this
// widget. Never forward a URL from the page to a shell or the desktop.
unsafe extern "C" fn policy(_: Ptr, decision: Ptr, kind: i32, data: Ptr) -> i32 {
    let api = &(*(data as *const Player)).api;
    if kind == 0 {
        let action = (api.webkit_navigation_policy_decision_get_navigation_action)(decision);
        let request = (api.webkit_navigation_action_get_request)(action);
        let uri = (api.webkit_uri_request_get_uri)(request);
        if !uri.is_null() && allowed(CStr::from_ptr(uri).to_bytes()) {
            return 0;
        }
    } else if kind != 1 {
        return 0; // resource response, not a navigation or popup
    }
    (api.webkit_policy_decision_ignore)(decision);
    1
}

// Signal EOF to the parent on a renderer crash instead of leaving stale
// playback controls awaiting events from a dead process.
unsafe extern "C" fn terminated(_: Ptr, _: i32, data: Ptr) {
    report_error(-45);
    (*(data as *const Player)).quit();
}

unsafe extern "C" fn message(_: Ptr, result: Ptr, data: Ptr) {
    let player = &*(data as *const Player);
    let api = &player.api;
    let js = match &player.toolkit {
        Toolkit::Three(gtk) => (gtk.webkit_javascript_result_get_js_value)(result),
        Toolkit::Four(_, _) => result, // WebKitGTK 6.0 passes JSCValue directly.
    };
    if js.is_null() || (api.jsc_value_is_string)(js) == 0 {
        return;
    }
    let value = (api.jsc_value_to_string)(js);
    if !value.is_null() {
        // Re-serialize to a single line and drop the frame key.
        if let Some(event) = accept(CStr::from_ptr(value).to_bytes(), &player.key) {
            let _ = writeln!(io::stdout().lock(), "{event}");
        }
        (api.g_free)(value.cast());
    }
}

unsafe extern "C" fn tick(data: Ptr) -> i32 {
    let player = &*(data as *const Player);
    let api = &player.api;
    let window = player.window;
    for _ in 0..16 {
        let command = match player.commands.try_recv() {
            Ok(v) => v,
            Err(TryRecvError::Empty) => return 1,
            Err(TryRecvError::Disconnected) => {
                player.quit();
                return 0;
            }
        };
        match command["cmd"].as_str() {
            Some("quit") => {
                player.quit();
                return 0;
            }
            Some("hide") => (api.gtk_widget_set_visible)(window, 0),
            Some("rect") => {
                if let Some(rect) = rect(&command) {
                    if let Err(e) = player.show(None, rect) {
                        report_error(e.0);
                        player.quit();
                        return 0;
                    }
                }
            }
            Some(_) => {
                // The parent only sends structured data, never JavaScript.
                if let Ok(script) =
                    CString::new(format!("window.sonexo && window.sonexo({command})"))
                {
                    (api.webkit_web_view_evaluate_javascript)(
                        player.view,
                        script.as_ptr(),
                        -1,
                        null(),
                        null(),
                        null_mut(),
                        null_mut(),
                        null_mut(),
                    );
                }
            }
            None => {}
        }
    }
    1
}

pub(super) fn run() -> Result<(), String> {
    start().map_err(|e| {
        report_error(e.0);
        e.1
    })
}

fn start() -> Result<(), Failure> {
    let (tx, rx) = mpsc::sync_channel(32);
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            let Ok(v @ Value::Object(_)) = serde_json::from_str(&line) else {
                break;
            };
            if line.len() > 4096 || tx.send(v).is_err() {
                break;
            }
        }
    });
    let init = rx.recv().map_err(|_| bounds("Missing player request"))?;
    let (x, y, w, h) = rect(&init).ok_or_else(|| bounds("Invalid video bounds"))?;
    let parent = init["parent"]
        .as_u64()
        .filter(|n| (1..=u32::MAX as u64).contains(n))
        .ok_or_else(parent_error)?;
    let video = init["video"]
        .as_str()
        .ok_or_else(|| bounds("Missing video"))?;
    let volume = init["volume"].as_u64().unwrap_or(70).min(100) as u8;
    let key = new_key()?;
    let html = CString::new(keyed(&page::html(video, volume), &key)).map_err(bounds)?;
    let base = CString::new(page::BASE).map_err(bounds)?;

    // SAFETY: this helper owns the process main thread and only initializes
    // GTK once. Signal user_data stays valid until process exit. All GTK
    // objects belong to the window, destroyed after leaving the main loop.
    unsafe {
        let (api, toolkit) = Toolkit::connect()?;
        let (window, view) = toolkit.widgets(&api);
        let main_loop = (api.g_main_loop_new)(null_mut(), 0);
        let settings = (api.webkit_web_view_get_settings)(view);
        (api.webkit_settings_set_media_playback_allows_inline)(settings, 1);
        (api.webkit_settings_set_media_playback_requires_user_gesture)(settings, 0);
        (api.webkit_settings_set_enable_fullscreen)(settings, 0);
        let manager = (api.webkit_web_view_get_user_content_manager)(view);
        let player = Box::into_raw(Box::new(Player {
            api,
            toolkit,
            main_loop,
            window,
            view,
            commands: rx,
            key,
        }));
        let api = &(*player).api;
        (api.g_signal_connect_data)(
            manager,
            c"script-message-received::sonexo".as_ptr(),
            message as *const (),
            player.cast(),
            null_mut(),
            0,
        );
        (api.g_signal_connect_data)(
            view,
            c"decide-policy".as_ptr(),
            policy as *const (),
            player.cast(),
            null_mut(),
            0,
        );
        (api.g_signal_connect_data)(
            view,
            c"web-process-terminated".as_ptr(),
            terminated as *const (),
            player.cast(),
            null_mut(),
            0,
        );
        if (*player).toolkit.register(manager) == 0 {
            return Err(incompatible("Cannot register player channel"));
        }
        (*player).show(Some(parent as c_ulong), (x, y, w, h))?;
        (api.webkit_web_view_load_html)(view, html.as_ptr(), base.as_ptr());
        (api.g_timeout_add)(30, tick, player.cast());
        (api.g_main_loop_run)(main_loop);
        match &(*player).toolkit {
            Toolkit::Three(gtk) => (gtk.gtk_widget_destroy)(window),
            Toolkit::Four(gtk, _) => (gtk.gtk_window_destroy)(window),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn player_bounds_are_finite_and_fit_the_x11_protocol() {
        let mut v = json!({"x": 0, "y": 5, "width": 350, "height": 200});
        assert_eq!(rect(&v), Some((0, 5, 350, 200)));
        for (key, invalid) in [("x", -1), ("y", 32768), ("width", 199), ("height", 0)] {
            let old = v[key].take();
            v[key] = invalid.into();
            assert!(rect(&v).is_none());
            v[key] = old;
        }
    }

    #[test]
    fn only_the_host_document_key_reaches_playback() {
        let key = new_key().unwrap();
        assert_eq!(key.len(), 32);
        assert_ne!(key, new_key().unwrap());
        let html = keyed(&page::html("Abc-123_456", 50), &key);
        assert!(html.contains(&format!("serial, key: '{key}'")));
        let error = keyed(&page::html("bad", 50), &key);
        assert!(error.contains(&format!(r#""key":"{key}""#)));
        let own = format!(r#"{{"event":"playing","serial":2,"key":"{key}"}}"#);
        assert_eq!(
            accept(own.as_bytes(), &key),
            Some(json!({"event": "playing", "serial": 2}))
        );
        for forged in [
            r#"{"event":"ended"}"#.to_string(),
            r#"{"event":"ended","key":"0000"}"#.to_string(),
            format!(
                r#"{{"event":"ended","key":"{key}","pad":"{}"}}"#,
                "x".repeat(1024)
            ),
            format!(r#"["{key}"]"#),
        ] {
            assert_eq!(accept(forged.as_bytes(), &key), None, "{forged}");
        }
    }

    #[test]
    fn navigation_stays_in_the_player_and_does_not_open_sign_in() {
        assert!(allowed(page::BASE.as_bytes()));
        assert!(allowed(
            b"https://www.youtube.com/embed/Abc-123_456?controls=1"
        ));
        for address in [
            "https://www.youtube.com/watch?v=Abc-123_456",
            "https://www.youtube.com.example.com/embed/Abc-123_456",
            "https://accounts.google.com",
            "file:///tmp/host.html",
        ] {
            assert!(!allowed(address.as_bytes()));
        }
    }
}
