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

// WebKitGTK 4.1 (GTK 3) ABI. All calls, including signals, run on GTK's
// main thread. Never unload these libraries: GLib keeps process-wide types
// and WebKit registers exit callbacks that refer to the loaded code.
macro_rules! bindings {
    ($($name:ident($($param:ty),*) $(-> $out:ty)?;)+) => {
        #[allow(non_snake_case)] // Preserve the exact exported Xlib symbol name.
        struct Api { $($name: unsafe extern "C" fn($($param),*) $(-> $out)?,)+ }
        impl Api {
            unsafe fn load() -> Result<Self, String> {
                // dlsym searches dependencies, including GTK, GLib and Xlib.
                let lib = libloading::Library::new("libwebkit2gtk-4.1.so.0")
                    .map_err(|e| e.to_string())?;
                let lib = Box::leak(Box::new(lib));
                Ok(Self { $($name: *lib.get(stringify!($name).as_bytes())
                    .map_err(|e| e.to_string())?,)+ })
            }
        }
    }
}
bindings! {
    gdk_set_allowed_backends(Str);
    gtk_init_check(Ptr,Ptr) -> i32;
    gtk_window_new(i32) -> Ptr;
    gtk_window_set_default_size(Ptr,i32,i32);
    gtk_window_move(Ptr,i32,i32);
    gtk_window_resize(Ptr,i32,i32);
    gtk_container_add(Ptr,Ptr);
    gtk_widget_realize(Ptr);
    gtk_widget_get_window(Ptr) -> Ptr;
    gtk_widget_get_display(Ptr) -> Ptr;
    gtk_widget_show_all(Ptr);
    gtk_widget_hide(Ptr);
    gtk_widget_destroy(Ptr);
    gtk_main();
    gtk_main_quit();
    gdk_x11_window_get_xid(Ptr) -> c_ulong;
    gdk_x11_display_get_xdisplay(Ptr) -> Ptr;
    XReparentWindow(Ptr,c_ulong,c_ulong,i32,i32) -> i32;
    g_signal_connect_data(Ptr,Str,*const (),Ptr,Ptr,i32) -> c_ulong;
    g_timeout_add(u32,unsafe extern "C" fn(Ptr) -> i32,Ptr) -> u32;
    g_object_unref(Ptr);
    g_free(Ptr);
    webkit_web_context_new_ephemeral() -> Ptr;
    webkit_web_view_new_with_context(Ptr) -> Ptr;
    webkit_web_view_get_settings(Ptr) -> Ptr;
    webkit_settings_set_media_playback_allows_inline(Ptr,i32);
    webkit_settings_set_media_playback_requires_user_gesture(Ptr,i32);
    webkit_settings_set_enable_fullscreen(Ptr,i32);
    webkit_web_view_get_user_content_manager(Ptr) -> Ptr;
    webkit_user_content_manager_register_script_message_handler(Ptr,Str) -> i32;
    webkit_web_view_load_html(Ptr,Str,Str);
    webkit_web_view_evaluate_javascript(Ptr,Str,isize,Str,Str,Ptr,Ptr,Ptr);
    webkit_javascript_result_get_js_value(Ptr) -> Ptr;
    jsc_value_is_string(Ptr) -> i32;
    jsc_value_to_string(Ptr) -> *mut c_char;
    webkit_navigation_policy_decision_get_navigation_action(Ptr) -> Ptr;
    webkit_navigation_action_get_request(Ptr) -> Ptr;
    webkit_uri_request_get_uri(Ptr) -> Str;
    webkit_policy_decision_ignore(Ptr);
}

struct Player {
    api: Api,
    window: Ptr,
    view: Ptr,
    commands: Receiver<Value>,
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
    let api = &(*(data as *const Player)).api;
    (api.gtk_main_quit)();
}

unsafe extern "C" fn message(_: Ptr, result: Ptr, data: Ptr) {
    let api = &(*(data as *const Player)).api;
    let js = (api.webkit_javascript_result_get_js_value)(result);
    if js.is_null() || (api.jsc_value_is_string)(js) == 0 {
        return;
    }
    let value = (api.jsc_value_to_string)(js);
    if !value.is_null() {
        let raw = CStr::from_ptr(value).to_bytes();
        if raw.len() <= 1024 {
            if let Ok(event @ Value::Object(_)) = serde_json::from_slice(raw) {
                // Re-serialize to a single line even for untrusted frames.
                let _ = writeln!(io::stdout().lock(), "{event}");
            }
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
                (api.gtk_main_quit)();
                return 0;
            }
        };
        match command["cmd"].as_str() {
            Some("quit") => {
                (api.gtk_main_quit)();
                return 0;
            }
            Some("hide") => (api.gtk_widget_hide)(window),
            Some("rect") => {
                if let Some((x, y, w, h)) = rect(&command) {
                    (api.gtk_window_move)(window, x, y);
                    (api.gtk_window_resize)(window, w, h);
                    (api.gtk_widget_show_all)(window);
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
    let init = rx.recv().map_err(|_| "Missing player request")?;
    let (x, y, w, h) = rect(&init).ok_or("Invalid video bounds")?;
    let parent = init["parent"]
        .as_u64()
        .filter(|n| (1..=u32::MAX as u64).contains(n))
        .ok_or("Invalid XID")?;
    let video = init["video"].as_str().ok_or("Missing video")?;
    let volume = init["volume"].as_u64().unwrap_or(70).min(100) as u8;
    let html = CString::new(page::html(video, volume)).map_err(|e| e.to_string())?;
    let base = CString::new(page::BASE).map_err(|e| e.to_string())?;

    // SAFETY: this helper owns the process main thread and only initializes
    // GTK once. Signal user_data stays valid until process exit. All GTK
    // objects belong to the window, destroyed after leaving the main loop.
    unsafe {
        let api = Api::load()?;
        (api.gdk_set_allowed_backends)(c"x11".as_ptr());
        if (api.gtk_init_check)(null_mut(), null_mut()) == 0 {
            return Err("GTK could not connect to X11".into());
        }
        let window = (api.gtk_window_new)(1); // GTK_WINDOW_POPUP, unmanaged
        let context = (api.webkit_web_context_new_ephemeral)();
        let view = (api.webkit_web_view_new_with_context)(context);
        (api.g_object_unref)(context);
        let settings = (api.webkit_web_view_get_settings)(view);
        (api.webkit_settings_set_media_playback_allows_inline)(settings, 1);
        (api.webkit_settings_set_media_playback_requires_user_gesture)(settings, 0);
        (api.webkit_settings_set_enable_fullscreen)(settings, 0);
        let manager = (api.webkit_web_view_get_user_content_manager)(view);
        let player = Box::into_raw(Box::new(Player {
            api,
            window,
            view,
            commands: rx,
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
        if (api.webkit_user_content_manager_register_script_message_handler)(
            manager,
            c"sonexo".as_ptr(),
        ) == 0
        {
            return Err("Cannot register player channel".into());
        }

        (api.gtk_container_add)(window, view);
        (api.gtk_window_set_default_size)(window, w, h);
        (api.gtk_window_move)(window, x, y);
        (api.gtk_widget_realize)(window);
        let display = (api.gdk_x11_display_get_xdisplay)((api.gtk_widget_get_display)(window));
        let xid = (api.gdk_x11_window_get_xid)((api.gtk_widget_get_window)(window));
        // Same connection and before the first map: the video never appears
        // as a separate top-level window, even with a tiling compositor.
        (api.XReparentWindow)(display, xid, parent as c_ulong, x, y);
        (api.gtk_widget_show_all)(window);
        (api.webkit_web_view_load_html)(view, html.as_ptr(), base.as_ptr());
        (api.g_timeout_add)(30, tick, player.cast());
        (api.gtk_main)();
        (api.gtk_widget_destroy)(window);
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
