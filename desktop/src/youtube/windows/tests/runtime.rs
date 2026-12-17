//! CI integration test with a real WebView2 child, no network or account.
use super::super::*;
use ::windows::Win32::{Foundation::BOOL, UI::WindowsAndMessaging::*};
use eframe::egui::{pos2, vec2};
use std::{
    sync::mpsc::{sync_channel, Receiver},
    time::{Duration, Instant},
};

struct Window(HWND);
impl Drop for Window {
    fn drop(&mut self) {
        // SAFETY: this test thread owns the window for its whole lifetime.
        unsafe {
            let _ = DestroyWindow(self.0);
        }
    }
}

// Exercise the same bridge, CSP, controller and command path as in the app.
// Keep this deterministic even if CI marks its virtual display as occluded.
fn fixture() -> String {
    let doc = html("EM2Fnp_qnE8", 65);
    let (local, _) = doc.split_once("<script src=").unwrap();
    format!(
        "{local}{}",
        r#"
<script>
const YT = {
  PlayerState: {PLAYING:1},
  Player:class {
    constructor(id,options) {
      this.level = 0;
      this.events = options.events;
      this.events.onReady({target:this});
    }
    setVolume(n){this.level=n}
    getVolume(){return this.level}
    getCurrentTime(){return 24}
    getDuration(){return 239}
    getPlayerState(){return 2}
    isMuted(){return false}
    playVideo(){}
    pauseVideo(){this.events.onStateChange({data:2})}
  }
};
onYouTubeIframeAPIReady();
</script>"#
    )
}

fn receive(player: &mut Player, rx: &Receiver<String>, expected: &str) -> serde_json::Value {
    let deadline = Instant::now() + Duration::from_secs(45);
    while Instant::now() < deadline {
        // SAFETY: the test operates its own STA window on this thread.
        unsafe {
            let mut msg = MSG::default();
            for _ in 0..128 {
                if !PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                    break;
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        player.update(None).expect("update WebView2 child");
        while let Ok(line) = rx.try_recv() {
            let event: serde_json::Value = serde_json::from_str(&line).unwrap();
            assert_ne!(event["event"], "error", "{event}");
            if event["event"] == expected {
                return event;
            }
        }
        std::thread::sleep(Duration::from_millis(8));
    }
    panic!(
        "WebView2 timed out waiting for {expected}, loaded={}",
        player.loaded
    );
}

#[test]
#[ignore = "requires a Windows desktop and the Microsoft Edge WebView2 Runtime"]
fn webview2_host_round_trip() {
    // SAFETY: the system-provided STATIC class requires no custom WndProc.
    let hwnd = Window(unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            w!("STATIC"),
            w!("Sonexo WebView2 CI"),
            WS_OVERLAPPEDWINDOW | WS_VISIBLE,
            0,
            0,
            800,
            600,
            None,
            None,
            None,
            None,
        )
        .unwrap()
    });
    let mut host = Host::default();
    let (tx, rx) = sync_channel(32);
    host.attach(hwnd.0, fixture(), tx)
        .expect("start WebView2 in private mode");
    let player = host.player.as_mut().unwrap();
    let rect = Rect::from_min_size(pos2(70., 40.), vec2(480., 270.));
    player.update(Some(WidgetRequest::Show { rect })).unwrap();
    receive(player, &rx, "ready");
    // SAFETY: the test's HWND and controller remain on their creating thread.
    unsafe {
        let mut parent = HWND::default();
        let mut placement = RECT::default();
        let controller = &player.controller.as_ref().unwrap().0;
        controller.ParentWindow(&mut parent).unwrap();
        assert_eq!(parent, hwnd.0);
        controller.Bounds(&mut placement).unwrap();
        assert_eq!(placement, bounds(rect).unwrap());
    }
    player
        .update(Some(WidgetRequest::Command(
            r#"{"cmd":"volume","value":37}"#.into(),
        )))
        .unwrap();
    player
        .update(Some(WidgetRequest::Command(r#"{"cmd":"pause"}"#.into())))
        .unwrap();
    let pause = receive(player, &rx, "paused");
    assert_eq!(pause["volume"], 37);
    assert_eq!(pause["position"], 24);
    player.update(Some(WidgetRequest::Hide)).unwrap();
    let mut visible = BOOL::default();
    unsafe {
        player
            .controller
            .as_ref()
            .unwrap()
            .0
            .IsVisible(&mut visible)
            .unwrap();
    }
    assert!(!visible.as_bool());
    let pending = Rc::downgrade(&player.pending);
    host.player = None;
    assert!(pending.upgrade().is_none());
    println!(
        "WebView2 child, placement, local document, volume, pause, hide and session cleanup OK"
    );
}
