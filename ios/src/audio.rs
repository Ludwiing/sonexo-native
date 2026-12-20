//! AVPlayer owns playback. All state and UI entry points run on the main thread.
//! KVO, notification and remote-control callbacks only enqueue retained objects.

use crate::{
    objc::{add, class, nil, ns, sel, send0, send1, send2, send3, send4, text, Id, Sel},
    ui,
};
use std::cell::Cell;

// The arm64 Objective-C ABI returns CMTime indirectly via x8, using the
// standard C calling convention (no objc_msgSend_stret on arm64).
#[repr(C)]
#[derive(Clone, Copy)]
struct CMTime {
    value: i64,
    timescale: i32,
    flags: u32,
    epoch: i64,
}

extern "C" {
    fn CMTimeMakeWithSeconds(seconds: f64, timescale: i32) -> CMTime;
    fn CMTimeGetSeconds(time: CMTime) -> f64;

    static AVAudioSessionCategoryPlayback: Id;
    static AVAudioSessionInterruptionNotification: Id;
    static AVAudioSessionInterruptionTypeKey: Id;
    static AVAudioSessionInterruptionOptionKey: Id;
    static AVAudioSessionRouteChangeNotification: Id;
    static AVAudioSessionRouteChangeReasonKey: Id;
    static AVAudioSessionMediaServicesWereResetNotification: Id;
    static AVPlayerItemDidPlayToEndTimeNotification: Id;
    static AVPlayerItemFailedToPlayToEndTimeNotification: Id;
    static AVPlayerItemTimeJumpedNotification: Id;

    static MPMediaItemPropertyTitle: Id;
    static MPMediaItemPropertyArtist: Id;
    static MPMediaItemPropertyPlaybackDuration: Id;
    static MPNowPlayingInfoPropertyElapsedPlaybackTime: Id;
    static MPNowPlayingInfoPropertyPlaybackRate: Id;
}

const STATUS_FAILED: isize = 2; // AVPlayerStatusFailed and AVPlayerItemStatusFailed
const TIME_CONTROL_PLAYING: isize = 2;
const INTERRUPTION_BEGAN: usize = 1;
const SHOULD_RESUME: usize = 1;
const OLD_DEVICE_UNAVAILABLE: usize = 2;
const NOTIFY_OTHERS_ON_DEACTIVATION: usize = 1;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Intent {
    Paused,
    Playing,
    Interrupted,
}

#[derive(Clone, Copy)]
struct Track {
    player: Id, // +1; owns its sole, immutable currentItem reference
    item: Id,
    info: Id, // +1 NSMutableDictionary, copied by MPNowPlayingInfoCenter
    intent: Intent,
}

thread_local! {
    static TRACK: Cell<Option<Track>> = const { Cell::new(None) };
    static DELEGATE: Cell<Id> = const { Cell::new(nil) };
}

const COMMANDS: [&str; 6] = [
    "playCommand",
    "pauseCommand",
    "togglePlayPauseCommand",
    "nextTrackCommand",
    "previousTrackCommand",
    "changePlaybackPositionCommand",
];

pub unsafe fn register(cls: Id) {
    add(cls, "audioCommand:", command as *const _, "q@:@");
    add(cls, "audioRunCommand:", run_command as *const _, "v@:@");
    add(cls, "audioNotice:", notice as *const _, "v@:@");
    add(cls, "audioRunNotice:", run_notice as *const _, "v@:@");
    add(cls, "audioChanged:", changed as *const _, "v@:@");
    add(cls, "audioFailed:", failed as *const _, "v@:@");
    add(
        cls,
        "observeValueForKeyPath:ofObject:change:context:",
        observed as *const _,
        "v@:@@@^v",
    );
}

unsafe fn session() -> Id {
    send0(class("AVAudioSession"), "sharedInstance")
}

unsafe fn now_playing() -> Id {
    send0(class("MPNowPlayingInfoCenter"), "defaultCenter")
}

unsafe fn commands() -> Id {
    send0(class("MPRemoteCommandCenter"), "sharedCommandCenter")
}

pub unsafe fn setup(delegate: Id) {
    if DELEGATE.get() != nil {
        return;
    }
    DELEGATE.set(delegate);
    let center: Id = send0(class("NSNotificationCenter"), "defaultCenter");
    for (name, source) in [
        (AVAudioSessionInterruptionNotification, session()),
        (AVAudioSessionRouteChangeNotification, session()),
        (AVAudioSessionMediaServicesWereResetNotification, nil),
        (AVPlayerItemDidPlayToEndTimeNotification, nil),
        (AVPlayerItemFailedToPlayToEndTimeNotification, nil),
        (AVPlayerItemTimeJumpedNotification, nil),
    ] {
        send4::<(), _, _, _, _>(
            center,
            "addObserver:selector:name:object:",
            delegate,
            sel("audioNotice:"),
            name,
            source,
        );
    }
    for name in COMMANDS {
        let cmd: Id = send0(commands(), name);
        send2::<(), _, _>(cmd, "addTarget:action:", delegate, sel("audioCommand:"));
        send1::<(), _>(cmd, "setEnabled:", false);
    }
}

// waitUntilDone:NO also defers callbacks that arrive synchronously while
// AVPlayer is being configured or torn down on the main thread.
unsafe fn enqueue(delegate: Id, method: &str, object: Id) {
    send3::<(), _, _, _>(
        delegate,
        "performSelectorOnMainThread:withObject:waitUntilDone:",
        sel(method),
        object,
        false,
    );
}

unsafe extern "C" fn command(delegate: Id, _: Sel, event: Id) -> isize {
    enqueue(delegate, "audioRunCommand:", event);
    0 // MPRemoteCommandHandlerStatusSuccess
}

unsafe extern "C" fn run_command(_: Id, _: Sel, event: Id) {
    if TRACK.get().is_none() {
        return;
    }
    let cmd: Id = send0(event, "command");
    let matches = |name| cmd == send0::<Id>(commands(), name);
    if matches("nextTrackCommand") {
        return ui::next();
    }
    if matches("previousTrackCommand") {
        return ui::previous();
    }
    if matches("changePlaybackPositionCommand") {
        seek(send0(event, "positionTime"));
    } else if matches("pauseCommand") || (matches("togglePlayPauseCommand") && playing()) {
        pause();
    } else if matches("playCommand") || matches("togglePlayPauseCommand") {
        resume();
    }
    ui::refresh();
}

unsafe extern "C" fn notice(delegate: Id, _: Sel, notification: Id) {
    enqueue(delegate, "audioRunNotice:", notification);
}

unsafe fn value(note: Id, key: Id) -> usize {
    let info: Id = send0(note, "userInfo");
    let number: Id = send1(info, "objectForKey:", key);
    send0(number, "unsignedIntegerValue")
}

unsafe extern "C" fn run_notice(_: Id, _: Sel, note: Id) {
    let Some(track) = TRACK.get() else {
        return;
    };
    let name: Id = send0(note, "name");
    let matches = |kind: Id| send1::<bool, _>(name, "isEqualToString:", kind);
    if matches(AVAudioSessionInterruptionNotification) {
        if value(note, AVAudioSessionInterruptionTypeKey) == INTERRUPTION_BEGAN {
            if track.intent == Intent::Playing {
                suspend(track, Intent::Interrupted);
            }
        } else if track.intent == Intent::Interrupted {
            if value(note, AVAudioSessionInterruptionOptionKey) & SHOULD_RESUME != 0 {
                resume();
            } else {
                pause();
            }
        }
    } else if matches(AVAudioSessionRouteChangeNotification) {
        if value(note, AVAudioSessionRouteChangeReasonKey) != OLD_DEVICE_UNAVAILABLE {
            return;
        }
        // Also cancel pending auto-resume if headphones were removed during a call.
        pause();
    } else if matches(AVAudioSessionMediaServicesWereResetNotification) {
        return report_failure();
    } else if send0::<Id>(note, "object") != track.item {
        // Ignore notifications queued by a replaced or unrelated item.
        return;
    } else if matches(AVPlayerItemFailedToPlayToEndTimeNotification) {
        return report_failure();
    } else if matches(AVPlayerItemDidPlayToEndTimeNotification) {
        if track.intent == Intent::Playing {
            pause();
            return ui::next();
        }
    } else if matches(AVPlayerItemTimeJumpedNotification) {
        publish(track);
    }
    ui::refresh();
}

unsafe fn observe(track: Track, enable: bool) {
    for (object, key) in [
        (track.player, "status"),
        (track.player, "timeControlStatus"),
        (track.item, "status"),
        (track.item, "duration"),
    ] {
        if enable {
            send4::<(), _, _, _, _>(
                object,
                "addObserver:forKeyPath:options:context:",
                DELEGATE.get(),
                ns(key),
                0usize,
                nil,
            );
        } else {
            send3::<(), _, _, _>(
                object,
                "removeObserver:forKeyPath:context:",
                DELEGATE.get(),
                ns(key),
                nil,
            );
        }
    }
}

unsafe extern "C" fn observed(delegate: Id, _: Sel, _: Id, object: Id, _: Id, _: Id) {
    enqueue(delegate, "audioChanged:", object);
}

unsafe extern "C" fn changed(_: Id, _: Sel, object: Id) {
    let Some(track) = TRACK.get() else {
        return;
    };
    if object != track.player && object != track.item {
        return;
    }
    // Initial load failures do not always generate FailedToPlayToEndTime.
    if send0::<isize>(track.item, "status") == STATUS_FAILED
        || send0::<isize>(track.player, "status") == STATUS_FAILED
    {
        return report_failure();
    }
    publish(track);
    ui::refresh();
}

unsafe extern "C" fn failed(_: Id, _: Sel, player: Id) {
    if TRACK
        .get()
        .is_some_and(|t| player == t.player && t.intent == Intent::Paused)
    {
        report_failure();
    }
}

unsafe fn report_failure() {
    stop();
    ui::failed();
}

unsafe fn activate() -> Result<(), String> {
    let audio = session();
    let mut error = nil;
    let out = &mut error as *mut Id;
    if !send2::<bool, _, _>(
        audio,
        "setCategory:error:",
        AVAudioSessionCategoryPlayback,
        out,
    ) || !send2::<bool, _, _>(audio, "setActive:error:", true, out)
    {
        let reason = text(send0(error, "localizedDescription"));
        return Err(if reason.is_empty() {
            "No se pudo activar la salida de audio.".into()
        } else {
            reason
        });
    }
    Ok(())
}

unsafe fn detach() {
    if let Some(old) = TRACK.take() {
        observe(old, false);
        send0::<()>(old.player, "pause");
        send0::<()>(old.player, "release");
        send0::<()>(old.info, "release");
    }
}

pub unsafe fn stop() {
    if TRACK.get().is_none() {
        return;
    }
    detach();
    send1::<(), _>(now_playing(), "setNowPlayingInfo:", nil);
    for name in COMMANDS {
        send1::<(), _>(send0::<Id>(commands(), name), "setEnabled:", false);
    }
    let _ = send3::<bool, _, _, _>(
        session(),
        "setActive:withOptions:error:",
        false,
        NOTIFY_OTHERS_ON_DEACTIVATION,
        nil,
    );
}

pub unsafe fn play(url: Id, title: &str, artist: &str) -> Result<(), String> {
    if url == nil
        || (!send0::<bool>(url, "isFileURL")
            && !text(send0(url, "scheme")).eq_ignore_ascii_case("https"))
    {
        stop();
        return Err("Selecciona un archivo local o una URL HTTPS.".into());
    }
    let player: Id = send1(send0::<Id>(class("AVPlayer"), "alloc"), "initWithURL:", url);
    let item: Id = send0(player, "currentItem");
    if item == nil {
        send0::<()>(player, "release");
        stop();
        return Err("No se pudo abrir el audio.".into());
    }
    if let Err(reason) = activate() {
        send0::<()>(player, "release");
        stop();
        return Err(reason);
    }
    // Do not deactivate the session between tracks in a background queue.
    let first = TRACK.get().is_none();
    detach();
    let info: Id = send0(class("NSMutableDictionary"), "new");
    send2::<(), _, _>(
        info,
        "setObject:forKey:",
        ns(title),
        MPMediaItemPropertyTitle,
    );
    send2::<(), _, _>(
        info,
        "setObject:forKey:",
        ns(artist),
        MPMediaItemPropertyArtist,
    );
    let track = Track {
        player,
        item,
        info,
        intent: Intent::Playing,
    };
    TRACK.set(Some(track));
    observe(track, true);
    if first {
        for name in COMMANDS {
            send1::<(), _>(send0::<Id>(commands(), name), "setEnabled:", true);
        }
    }
    send0::<()>(player, "play");
    publish(track);
    // Cover a fast local load that completed before observation began.
    enqueue(DELEGATE.get(), "audioChanged:", player);
    Ok(())
}

unsafe fn suspend(mut track: Track, intent: Intent) {
    track.intent = intent;
    TRACK.set(Some(track));
    send0::<()>(track.player, "pause");
    publish(track);
}

pub unsafe fn pause() {
    if let Some(track) = TRACK.get() {
        suspend(track, Intent::Paused);
    }
}

pub unsafe fn resume() {
    let Some(mut track) = TRACK.get() else {
        return;
    };
    if activate().is_err() {
        suspend(track, Intent::Paused);
        enqueue(DELEGATE.get(), "audioFailed:", track.player);
        return;
    }
    let (position, duration) = progress();
    if duration > 0.0 && position >= duration {
        seek(0.0);
    }
    track.intent = Intent::Playing;
    TRACK.set(Some(track));
    send0::<()>(track.player, "play");
    publish(track);
}

/// Includes buffering so Pause can cancel a pending play request.
pub unsafe fn playing() -> bool {
    TRACK
        .get()
        .is_some_and(|track| track.intent == Intent::Playing)
}

unsafe fn seconds(value: CMTime) -> f64 {
    let result = CMTimeGetSeconds(value);
    if result.is_finite() {
        result.max(0.0)
    } else {
        0.0
    }
}

pub unsafe fn progress() -> (f64, f64) {
    let Some(track) = TRACK.get() else {
        return (0.0, 0.0);
    };
    (
        seconds(send0(track.player, "currentTime")),
        seconds(send0(track.item, "duration")),
    )
}

pub unsafe fn seek(seconds: f64) {
    let Some(track) = TRACK.get() else {
        return;
    };
    let duration = progress().1;
    if !seconds.is_finite() || duration <= 0.0 {
        return;
    }
    let time = CMTimeMakeWithSeconds(seconds.clamp(0.0, duration), 600);
    send1::<(), _>(track.player, "seekToTime:", time);
    // AVPlayerItemTimeJumpedNotification publishes the actual resolved time.
}

unsafe fn publish(track: Track) {
    let (elapsed, duration) = progress();
    let advancing = track.intent == Intent::Playing
        && send0::<isize>(track.player, "timeControlStatus") == TIME_CONTROL_PLAYING;
    let rate = if advancing {
        send0::<f32>(track.player, "rate") as f64
    } else {
        0.0
    };
    // The system extrapolates elapsed time from this anchor between changes.
    for (key, value) in [
        (MPMediaItemPropertyPlaybackDuration, duration),
        (MPNowPlayingInfoPropertyElapsedPlaybackTime, elapsed),
        (MPNowPlayingInfoPropertyPlaybackRate, rate),
    ] {
        let number: Id = send1(class("NSNumber"), "numberWithDouble:", value);
        send2::<(), _, _>(track.info, "setObject:forKey:", number, key);
    }
    send1::<(), _>(now_playing(), "setNowPlayingInfo:", track.info);
}
