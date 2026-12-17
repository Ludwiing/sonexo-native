//! Native AppKit child view. Only the official YouTube player runs in the
//! web view. The orbit, library, queue and transport remain in the Rust UI.
use super::{embedded::MacRequest, page};
use block2::DynBlock;
use eframe::egui::Rect;
use objc2::{
    class, define_class, extern_protocol, msg_send,
    rc::{Allocated, Retained},
    runtime::AnyObject,
    DefinedClass, MainThreadOnly,
};
use objc2_foundation::{
    MainThreadMarker, NSObject, NSObjectProtocol, NSPoint, NSRect, NSSize, NSString, NSURL,
};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::{cell::RefCell, sync::mpsc::SyncSender};

#[link(name = "WebKit", kind = "framework")]
extern "C" {}

type Events = SyncSender<String>;
const FAILURE: &str = r#"{"event":"error","code":0}"#;

fn permitted(main: bool, url: &str) -> bool {
    url == "about:blank"
        || if main {
            url == page::BASE
        } else {
            url.starts_with("https://www.youtube.com/embed/")
                || url.starts_with("https://www.youtube-nocookie.com/embed/")
        }
}

// SAFETY: Both WebKit protocols inherit from NSObjectProtocol. This
// subset declares the required message handler and navigation callbacks.
extern_protocol!(
    /// # Safety
    /// Implement the WebKit message selector with a valid WKScriptMessage on the main thread.
    #[allow(clippy::missing_safety_doc)]
    unsafe trait WKScriptMessageHandler: NSObjectProtocol {
        #[unsafe(method(userContentController:didReceiveScriptMessage:))]
        unsafe fn message(&self, controller: &AnyObject, message: &AnyObject);
    }
);
extern_protocol!(
    /// # Safety
    /// Resolve each WebKit navigation policy block once, on the main thread.
    #[allow(clippy::missing_safety_doc)]
    unsafe trait WKNavigationDelegate: NSObjectProtocol {
        #[optional]
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        unsafe fn navigate(
            &self,
            view: &AnyObject,
            action: &AnyObject,
            decide: &DynBlock<dyn Fn(isize)>,
        );
        #[optional]
        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        unsafe fn terminated(&self, view: &AnyObject);
    }
);

define_class!(
    // SAFETY: NSObject imposes no extra subclassing constraints. WebKit calls
    // these WKScriptMessageHandler and WKNavigationDelegate selectors on the
    // main thread. No callbacks hold a pointer to the egui application.
    #[unsafe(super = NSObject)]
    #[thread_kind = MainThreadOnly]
    #[ivars = Events]
    struct SonexoPlayerBridge;

    unsafe impl NSObjectProtocol for SonexoPlayerBridge {}

    unsafe impl WKScriptMessageHandler for SonexoPlayerBridge {
        #[unsafe(method(userContentController:didReceiveScriptMessage:))]
        unsafe fn message(&self, _controller: &AnyObject, message: &AnyObject) {
            // SAFETY: WebKit supplies a WKScriptMessage. Only accept messages
            // from our own top-level HTML, never from an embedded frame.
            unsafe {
                let frame: Retained<AnyObject> = msg_send![message, frameInfo];
                let main: bool = msg_send![&*frame, isMainFrame];
                if !main {
                    return;
                }
                let body: Retained<AnyObject> = msg_send![message, body];
                if let Some(text) = body
                    .downcast_ref::<NSString>()
                    .filter(|s| s.length() <= 1024)
                {
                    let line = text.to_string();
                    if !line.contains(['\n', '\r']) {
                        let _ = self.ivars().try_send(line);
                    }
                }
            }
        }
    }

    unsafe impl WKNavigationDelegate for SonexoPlayerBridge {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        unsafe fn navigate(
            &self,
            _view: &AnyObject,
            action: &AnyObject,
            decide: &DynBlock<dyn Fn(isize)>,
        ) {
            // SAFETY: WKNavigationActionPolicy is NSInteger. Resolve the
            // decision exactly once, including for a popup (nil target).
            let allow = unsafe {
                let target: Option<Retained<AnyObject>> = msg_send![action, targetFrame];
                target.is_some_and(|frame| {
                    let main: bool = msg_send![&*frame, isMainFrame];
                    let request: Retained<AnyObject> = msg_send![action, request];
                    let url: Option<Retained<NSURL>> = msg_send![&*request, URL];
                    url.and_then(|u| u.absoluteString())
                        .is_some_and(|s| permitted(main, &s.to_string()))
                })
            };
            decide.call((if allow { 1 } else { 0 },));
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        unsafe fn terminated(&self, _view: &AnyObject) {
            let _ = self.ivars().try_send(FAILURE.into());
        }
    }
);

struct Player {
    view: Retained<AnyObject>,
    bridge: Retained<SonexoPlayerBridge>,
    // Load only after the first valid, visible frame has been laid out.
    html: Option<Retained<NSString>>,
}

impl Player {
    fn new(video: &str, volume: u8, events: Events, mtm: MainThreadMarker) -> Self {
        // SAFETY: These are public AppKit/WebKit selectors on macOS 12+.
        // WKWebView and its configuration are created on the main thread.
        // Keep the weak navigation delegate alive for the entire view lifetime.
        unsafe {
            let bridge = SonexoPlayerBridge::alloc(mtm).set_ivars(events);
            let bridge: Retained<SonexoPlayerBridge> = msg_send![super(bridge), init];
            let config: Retained<AnyObject> = msg_send![class!(WKWebViewConfiguration), new];
            let store: Retained<AnyObject> =
                msg_send![class!(WKWebsiteDataStore), nonPersistentDataStore];
            let _: () = msg_send![&*config, setWebsiteDataStore: &*store];
            let _: () = msg_send![&*config, setMediaTypesRequiringUserActionForPlayback: 0usize];
            let manager: Retained<AnyObject> = msg_send![&*config, userContentController];
            let name = NSString::from_str("sonexo");
            let _: () = msg_send![&*manager, addScriptMessageHandler: &*bridge, name: &*name];
            let view: Allocated<AnyObject> = msg_send![class!(WKWebView), alloc];
            let view: Retained<AnyObject> =
                msg_send![view, initWithFrame: NSRect::default(), configuration: &*config];
            let _: () = msg_send![&*view, setNavigationDelegate: &*bridge];
            Self {
                view,
                bridge,
                html: Some(NSString::from_str(&page::html(video, volume))),
            }
        }
    }

    fn show(&mut self, frame: &eframe::Frame, rect: Rect) -> Option<()> {
        let RawWindowHandle::AppKit(handle) = frame.window_handle().ok()?.as_raw() else {
            return None;
        };
        // SAFETY: frame borrows the winit NSView throughout this call. The
        // view is never dereferenced on a worker or retained by a callback.
        unsafe {
            let parent = handle.ns_view.cast::<AnyObject>().as_ref();
            let window: Option<Retained<AnyObject>> = msg_send![parent, window];
            let window = window?;
            let scale: f64 = msg_send![&*window, backingScaleFactor];
            let bounds: NSRect = msg_send![parent, bounds];
            let flipped: bool = msg_send![parent, isFlipped];
            let placement = coordinates(rect, bounds, scale, flipped)?;
            let _: () = msg_send![&*self.view, setFrame: placement];
            let _: () = msg_send![&*self.view, setHidden: false];
            if let Some(html) = self.html.take() {
                let base = NSURL::URLWithString(&NSString::from_str(page::BASE))?;
                let _: () = msg_send![parent, addSubview: &*self.view];
                let nav: Option<Retained<AnyObject>> =
                    msg_send![&*self.view, loadHTMLString: &*html, baseURL: &*base];
                nav?;
            }
        }
        Some(())
    }

    fn command(&self, json: &str) {
        let Ok(value @ serde_json::Value::Object(_)) = serde_json::from_str(json) else {
            return;
        };
        let js = NSString::from_str(&format!("window.sonexo && window.sonexo({value})"));
        // SAFETY: WKWebView allows a nil completion handler.
        unsafe {
            let callback = None::<&DynBlock<dyn Fn(*mut AnyObject, *mut AnyObject)>>;
            let _: () =
                msg_send![&*self.view, evaluateJavaScript: &*js, completionHandler: callback];
        }
    }

    fn hide(&self) {
        self.command(r#"{"cmd":"pause"}"#);
        // SAFETY: WKWebView is an NSView on the main thread.
        unsafe {
            let _: () = msg_send![&*self.view, setHidden: true];
        }
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        // SAFETY: the player is confined to the main thread. Cancel outstanding
        // work before releasing the child and its retained message handler.
        unsafe {
            let _: () = msg_send![&*self.view, setNavigationDelegate: None::<&AnyObject>];
            let _: () = msg_send![&*self.view, stopLoading];
            let _: () = msg_send![&*self.view, removeFromSuperview];
        }
    }
}

fn coordinates(rect: Rect, bounds: NSRect, scale: f64, flipped: bool) -> Option<NSRect> {
    if !scale.is_finite() || scale <= 0. || !rect.is_finite() {
        return None;
    }
    let width = f64::from(rect.width()) / scale;
    let height = f64::from(rect.height()) / scale;
    if width < 200. || height < 200. {
        return None;
    }
    let x = bounds.origin.x + f64::from(rect.left()) / scale;
    let y = bounds.origin.y
        + if flipped {
            f64::from(rect.top()) / scale
        } else {
            bounds.size.height - f64::from(rect.bottom()) / scale
        };
    Some(NSRect::new(NSPoint::new(x, y), NSSize::new(width, height)))
}

thread_local! {
    static ACTIVE: RefCell<Option<Player>> = const { RefCell::new(None) };
}

pub(super) fn pump(frame: &eframe::Frame, request: Option<MacRequest>) {
    let Some(request) = request else { return };
    let Some(mtm) = MainThreadMarker::new() else {
        if let MacRequest::Open { events, .. } = request {
            let _ = events.try_send(FAILURE.into());
        }
        return;
    };
    ACTIVE.with_borrow_mut(|state| match request {
        MacRequest::Open {
            video,
            volume,
            events,
        } => {
            *state = Some(Player::new(&video, volume, events, mtm));
        }
        MacRequest::Close => *state = None,
        other => {
            let Some(player) = state else { return };
            match other {
                MacRequest::Show { rect } => {
                    if player.show(frame, rect).is_none() {
                        let _ = player.bridge.ivars().try_send(FAILURE.into());
                        *state = None;
                    }
                }
                MacRequest::Command(line) => player.command(&line),
                MacRequest::Hide => player.hide(),
                _ => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retina_and_flipped_coordinates() {
        let bounds = NSRect::new(NSPoint::new(0., 0.), NSSize::new(1364., 768.));
        let area = Rect::from_min_size(
            eframe::egui::pos2(526., 1090.),
            eframe::egui::vec2(712., 400.),
        );
        let f = coordinates(area, bounds, 2., true).unwrap();
        let normal = coordinates(area, bounds, 2., false).unwrap();
        assert_eq!(f.origin, NSPoint::new(263., 545.));
        assert_eq!(normal.origin, NSPoint::new(263., 23.));
        assert_eq!(f.size, NSSize::new(356., 200.));
        assert!(coordinates(area, bounds, 3., false).is_none());
    }

    #[test]
    fn restrict_top_level_and_new_content() {
        assert!(permitted(true, page::BASE));
        assert!(permitted(false, "https://www.youtube.com/embed/Abc123"));
        assert!(!permitted(true, "https://www.youtube.com/embed/Abc123"));
        assert!(!permitted(
            false,
            "https://www.youtube.com.evil.test/embed/Abc123"
        ));
    }
}
