//! The WebView2 controller is a child of eframe's HWND. COM calls, callbacks
//! and destruction stay on the UI thread. winit supplies the message loop.
use super::{embedded::WidgetRequest, page};
use ::windows::{
    core::{w, Interface, Result, HSTRING, PCWSTR, PWSTR},
    Win32::{
        Foundation::{E_FAIL, E_OUTOFMEMORY, HWND, RECT},
        System::{
            Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
            WinRT::EventRegistrationToken,
        },
        UI::{
            Shell::SHCreateMemStream,
            WindowsAndMessaging::{GetWindowRect, IsWindow},
        },
    },
};
use eframe::egui::Rect;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::{cell::RefCell, rc::Rc, sync::mpsc::SyncSender};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};

type Events = SyncSender<String>;
const LOAD_ERROR: &str = r#"{"event":"error","code":0}"#;
const RUNTIME_ERROR: &str = r#"{"event":"error","code":-1}"#;

fn html(video: &str, volume: u8) -> String {
    page::html(video, volume).replace(
        "window.webkit.messageHandlers.sonexo.postMessage",
        "window.chrome.webview.postMessage",
    )
}

fn bounds(rect: Rect) -> Option<RECT> {
    (rect.is_finite()
        && rect.left() >= 0.
        && rect.top() >= 0.
        && rect.width() >= 200.
        && rect.height() >= 200.
        && rect.right() <= 65535.
        && rect.bottom() <= 65535.)
        .then(|| RECT {
            left: rect.left().round() as i32,
            top: rect.top().round() as i32,
            right: rect.right().round() as i32,
            bottom: rect.bottom().round() as i32,
        })
}

// Only the top-level in-memory document can send playback reports.
fn report(source: &str, line: &str) -> bool {
    source == page::BASE && line.len() <= 1024 && !line.contains(['\r', '\n', '\0'])
}

fn bind(
    view: &ICoreWebView2,
    environment: ICoreWebView2Environment,
    body: String,
    events: Events,
) -> Result<()> {
    // SAFETY: WebView2 passes COM objects from this thread's apartment. The
    // controller retains its handlers until Close. None captures the controller.
    unsafe {
        let settings = view.Settings()?;
        settings.SetAreHostObjectsAllowed(false)?;
        settings.SetIsWebMessageEnabled(true)?;
        settings.SetAreDefaultContextMenusEnabled(false)?;
        settings.SetAreDevToolsEnabled(false)?;
        settings.SetAreDefaultScriptDialogsEnabled(false)?;
        settings.SetIsStatusBarEnabled(false)?;
        settings.SetIsZoomControlEnabled(false)?;
        settings
            .cast::<ICoreWebView2Settings3>()?
            .SetAreBrowserAcceleratorKeysEnabled(false)?;
        let mut token = EventRegistrationToken::default();
        view.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    let mut uri = PWSTR::null();
                    if args.Uri(&mut uri).is_err() || take_pwstr(uri) != page::BASE {
                        args.SetCancel(true)?;
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_NewWindowRequested(
            &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetHandled(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        if let Ok(newer) = view.cast::<ICoreWebView2_18>() {
            newer.add_LaunchingExternalUriScheme(
                &LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetCancel(true)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
        }
        view.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
            &DownloadStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        // Answer the app's HTTPS origin directly from memory. NavigateToString
        // would give the official IFrame API an opaque about:blank origin.
        let base = HSTRING::from(page::BASE);
        view.AddWebResourceRequestedFilter(&base, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT)?;
        view.add_WebResourceRequested(&WebResourceRequestedEventHandler::create(Box::new(move |_,args|{
            if let Some(args)=args {
                let mut uri=PWSTR::null();
                args.Request()?.Uri(&mut uri)?;
                if take_pwstr(uri) == page::BASE {
                    let stream=SHCreateMemStream(Some(body.as_bytes())).ok_or(E_OUTOFMEMORY)?;
                    let response=environment.CreateWebResourceResponse(&stream,200,w!("OK"),
                        w!("Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: strict-origin-when-cross-origin\r\n"))?;
                    args.SetResponse(&response)?;
                }
            }
            Ok(())
        })), &mut token)?;
        let failures = events.clone();
        view.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                    args.ProcessFailedKind(&mut kind)?;
                    if matches!(
                        kind,
                        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                            | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                            | COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED
                    ) {
                        let _ = failures.try_send(LOAD_ERROR.to_string());
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_WebMessageReceived(
            &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    let mut uri = PWSTR::null();
                    args.Source(&mut uri)?;
                    let source = take_pwstr(uri);
                    let mut data = PWSTR::null();
                    if args.TryGetWebMessageAsString(&mut data).is_ok() {
                        let line = take_pwstr(data);
                        if report(&source, &line) {
                            let _ = events.try_send(line);
                        }
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
    }
    Ok(())
}

struct Controller(ICoreWebView2Controller);
impl Drop for Controller {
    fn drop(&mut self) {
        // SAFETY: the wrapper is confined to the window's STA thread.
        unsafe {
            let _ = self.0.Close();
        }
    }
}

type Pending = Rc<RefCell<Option<Result<Controller>>>>;

// No nested message pump and no blocking wait. A late callback from a song
// that has been replaced cannot attach to its successor's window or channel.
fn start(parent: HWND, pending: &Pending, body: String, events: Events) -> Result<()> {
    let dir = directories::ProjectDirs::from("app", "Sonexo", crate::library::DATA_NAME).ok_or(E_FAIL)?;
    let cache = dir.cache_dir().join("WebView2");
    let path = HSTRING::from(cache.as_os_str());
    let weak = Rc::downgrade(pending);
    // SAFETY: the HWND belongs to the current UI thread. Callbacks use a
    // weak per-session destination and recheck the parent before attaching.
    unsafe {
        let handler =
            CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |status, env| {
                let Some(pending) = weak.upgrade() else {
                    return Ok(());
                };
                let create = || -> Result<()> {
                    status?;
                    if !IsWindow(parent).as_bool() {
                        return Err(E_FAIL.into());
                    }
                    let env = env.ok_or(E_FAIL)?;
                    let private = env.cast::<ICoreWebView2Environment10>()?;
                    let options = private.CreateCoreWebView2ControllerOptions()?;
                    options.SetIsInPrivateModeEnabled(true)?;
                    let ready = CreateCoreWebView2ControllerCompletedHandler::create(Box::new(
                        move |status, controller| {
                            let controller = controller.map(Controller);
                            if let Some(pending) = weak.upgrade() {
                                let result = status.and_then(|_| {
                                    let controller = controller.ok_or(E_FAIL)?;
                                    controller.0.SetIsVisible(false)?;
                                    controller
                                        .0
                                        .cast::<ICoreWebView2Controller4>()?
                                        .SetAllowExternalDrop(false)?;
                                    bind(&controller.0.CoreWebView2()?, env, body, events)?;
                                    Ok(controller)
                                });
                                *pending.borrow_mut() = Some(result);
                            }
                            Ok(())
                        },
                    ));
                    private.CreateCoreWebView2ControllerWithOptions(parent, &options, &ready)
                };
                if let Err(e) = create() {
                    *pending.borrow_mut() = Some(Err(e));
                }
                Ok(())
            }));
        CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &path, None, &handler)
    }
}

struct Player {
    events: Events,
    pending: Pending,
    parent: HWND,
    window: RECT,
    controller: Option<Controller>,
    placement: Option<RECT>,
    loaded: bool,
}
impl Player {
    fn command(&self, command: &str) -> Result<()> {
        if let Some(controller) = self.controller.as_ref().filter(|_| self.loaded) {
            if let Ok(v @ serde_json::Value::Object(_)) = serde_json::from_str(command) {
                let js = HSTRING::from(format!("window.sonexo && window.sonexo({v})"));
                // SAFETY: commands are serialized objects and the main
                // navigation is pinned to our in-memory player document.
                unsafe {
                    controller.0.CoreWebView2()?.ExecuteScript(&js, None)?;
                }
            }
        }
        Ok(())
    }

    fn update(&mut self, request: Option<WidgetRequest>) -> Result<()> {
        let mut layout = false;
        if let Some(result) = self.pending.borrow_mut().take() {
            self.controller = Some(result?);
            layout = true;
        }
        match request {
            Some(WidgetRequest::Show { rect }) => {
                self.placement = Some(bounds(rect).ok_or(E_FAIL)?);
                layout = true;
            }
            Some(WidgetRequest::Hide) => {
                self.command(r#"{"cmd":"pause"}"#)?;
                self.placement = None;
                layout = true;
            }
            Some(WidgetRequest::Command(data)) => self.command(&data)?,
            _ => {}
        }
        let Some(controller) = &self.controller else {
            return Ok(());
        };
        // SAFETY: physical pixel bounds are relative to the client area of
        // the same HWND used at creation. No unmanaged top-level window.
        unsafe {
            let mut window = RECT::default();
            GetWindowRect(self.parent, &mut window)?;
            if window != self.window {
                controller.0.NotifyParentWindowPositionChanged()?;
                self.window = window;
            }
            if layout {
                if let Some(rect) = self.placement {
                    controller.0.SetBounds(rect)?;
                    controller.0.SetIsVisible(true)?;
                    if !self.loaded {
                        controller
                            .0
                            .CoreWebView2()?
                            .Navigate(&HSTRING::from(page::BASE))?;
                        self.loaded = true;
                    }
                } else {
                    controller.0.SetIsVisible(false)?;
                }
            }
        }
        Ok(())
    }
}

#[derive(Default)]
struct Host {
    player: Option<Player>,
    initialized: bool,
}
impl Drop for Host {
    fn drop(&mut self) {
        self.player = None;
        if self.initialized {
            // SAFETY: balance the UI thread's single successful CoInitializeEx.
            unsafe {
                CoUninitialize();
            }
        }
    }
}
impl Host {
    fn open(
        &mut self,
        frame: &eframe::Frame,
        video: String,
        volume: u8,
        events: Events,
    ) -> Result<()> {
        let Some(RawWindowHandle::Win32(raw)) = frame.window_handle().ok().map(|h| h.as_raw())
        else {
            return Err(E_FAIL.into());
        };
        let parent = HWND(raw.hwnd.get() as *mut _);
        self.attach(parent, html(&video, volume), events)
    }

    fn attach(&mut self, parent: HWND, body: String, events: Events) -> Result<()> {
        self.player = None;
        if !self.initialized {
            // SAFETY: STA initialization on winit's UI thread, never the audio worker.
            unsafe {
                CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            }
            self.initialized = true;
        }
        let pending = Pending::default();
        start(parent, &pending, body, events.clone())?;
        self.player = Some(Player {
            events,
            pending,
            parent,
            window: RECT::default(),
            controller: None,
            placement: None,
            loaded: false,
        });
        Ok(())
    }
}
thread_local! {
    static HOST: RefCell<Host> = RefCell::new(Host::default());
}

pub(super) fn pump(frame: &eframe::Frame, request: Option<WidgetRequest>) {
    HOST.with_borrow_mut(|host| match request {
        Some(WidgetRequest::Close) => host.player = None,
        Some(WidgetRequest::Open {
            video,
            volume,
            events,
        }) => {
            if host.open(frame, video, volume, events.clone()).is_err() {
                let _ = events.try_send(RUNTIME_ERROR.to_string());
            }
        }
        _ => {
            if let Some(player) = &mut host.player {
                if player.update(request).is_err() {
                    let message = if player.controller.is_none() {
                        RUNTIME_ERROR
                    } else {
                        LOAD_ERROR
                    };
                    let _ = player.events.try_send(message.to_string());
                    host.player = None;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    mod runtime;
    use super::*;
    use eframe::egui::{pos2, vec2};
    #[test]
    fn private_document_uses_only_the_windows_message_bridge() {
        let doc = html("EM2Fnp_qnE8", 65);
        assert!(doc.contains("window.chrome.webview.postMessage"));
        assert!(!doc.contains("window.webkit"));
        assert!(doc.contains("videoId: 'EM2Fnp_qnE8'"));
        assert!(report(page::BASE, r#"{"event":"ready"}"#));
        assert!(!report("https://www.youtube.com/", "{}"));
        assert!(!report(page::BASE, "a\nb"));
    }
    #[test]
    fn physical_rect_rejects_undersized_or_invalid_slots() {
        let origin = pos2(128., 542.);
        let rect = Rect::from_min_size(origin, vec2(534., 300.));
        let b = bounds(rect).unwrap();
        assert_eq!((b.left, b.top, b.right, b.bottom), (128, 542, 662, 842));
        assert!(bounds(Rect::from_min_size(origin, vec2(300., 199.))).is_none());
        assert!(bounds(Rect::NOTHING).is_none());
    }
}
