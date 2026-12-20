//! YouTube's official player, presented inline on the main thread.
//! https://developers.google.com/youtube/terms/required-minimum-functionality

use crate::objc::{class, nil, ns, send0, send1, send2, text, Id, Rect};

// Keep a direct reference so the final link can't strip WebKit when all other
// classes are looked up via the Objective-C runtime.
extern "C" {
    #[link_name = "OBJC_CLASS_$_WKWebView"]
    static WEB_VIEW_CLASS: u8;
}

fn embed_url(id: &str) -> Option<String> {
    if id.len() != 11
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    {
        return None;
    }
    Some(format!(
        "https://www.youtube.com/embed/{id}?playsinline=1&autoplay=0"
    ))
}

fn fits(frame: &Rect) -> bool {
    frame.w.is_finite() && frame.h.is_finite() && frame.w >= 200.0 && frame.h >= 200.0
}

/// Returns a retained subview or nil. The caller must keep the player fully
/// visible and call close before covering it or when the app resigns active.
pub unsafe fn show(parent: Id, frame: Rect, id: &str) -> Id {
    let Some(url) = embed_url(id) else {
        return nil;
    };
    if parent.is_null() || !fits(&frame) {
        return nil;
    }
    let app: Id = send0(class("UIApplication"), "sharedApplication");
    if send0::<isize>(app, "applicationState") != 0 {
        return nil;
    }

    // A direct WebView navigation has no enclosing page to set Referer.
    // Read the installed identifier so signing with a different ID still works.
    let bundle: Id = send0(class("NSBundle"), "mainBundle");
    let identity = text(send0(bundle, "bundleIdentifier")).to_ascii_lowercase();
    if identity.is_empty() {
        return nil;
    }
    let destination: Id = send1(class("NSURL"), "URLWithString:", ns(&url));
    let request: Id = send1(class("NSMutableURLRequest"), "requestWithURL:", destination);
    send2::<(), _, _>(
        request,
        "setValue:forHTTPHeaderField:",
        ns(&format!("https://{identity}")),
        ns("Referer"),
    );

    let config: Id = send0(class("WKWebViewConfiguration"), "new");
    let data: Id = send0(class("WKWebsiteDataStore"), "nonPersistentDataStore");
    send1::<(), _>(config, "setWebsiteDataStore:", data);
    send1::<(), _>(config, "setAllowsInlineMediaPlayback:", true);
    send1::<(), _>(config, "setAllowsPictureInPictureMediaPlayback:", false);
    send1::<(), _>(config, "setAllowsAirPlayForMediaPlayback:", false);
    send1::<(), _>(
        config,
        "setMediaTypesRequiringUserActionForPlayback:",
        usize::MAX, // WKAudiovisualMediaTypeAll
    );
    let allocated: Id = send0(std::ptr::addr_of!(WEB_VIEW_CLASS) as Id, "alloc");
    let view: Id = send2(allocated, "initWithFrame:configuration:", frame, config);
    send0::<()>(config, "release");
    if view.is_null() {
        return nil;
    }
    send1::<(), _>(parent, "addSubview:", view);
    let navigation: Id = send1(view, "loadRequest:", request);
    if navigation.is_null() {
        close(view);
        return nil;
    }
    view
}

/// Reposition the same player without reloading the current video.
pub unsafe fn resize(view: Id, frame: Rect) {
    if view.is_null() {
        return;
    }
    if fits(&frame) {
        send1::<(), _>(view, "setFrame:", frame);
    } else {
        send1::<(), _>(view, "pauseAllMediaPlaybackWithCompletionHandler:", nil);
    }
}

/// Consumes the ownership returned by show. Stopping a pending navigation alone
/// would leave media that has already started playing unaffected.
pub unsafe fn close(view: Id) {
    if view.is_null() {
        return;
    }
    send2::<(), _, _>(
        view,
        "setAllMediaPlaybackSuspended:completionHandler:",
        true,
        nil,
    );
    send1::<(), _>(
        view,
        "closeAllMediaPresentationsWithCompletionHandler:",
        nil,
    );
    send0::<()>(view, "stopLoading");
    send0::<()>(view, "removeFromSuperview");
    send0::<()>(view, "release");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_viewport_dimensions_must_fit_the_player() {
        assert!(fits(&Rect::new(0., 0., 200., 200.)));
        assert!(!fits(&Rect::new(0., 0., 480., 199.)));
        assert!(!fits(&Rect::new(0., 0., 199., 270.)));
    }

    #[test]
    fn catalog_ids_cannot_modify_the_player_parameters() {
        assert_eq!(
            embed_url("Aa0-_678901").as_deref(),
            Some("https://www.youtube.com/embed/Aa0-_678901?playsinline=1&autoplay=0")
        );
        for id in ["", "123", "a?autoplay=", "1234567890/", "abcdef123456"] {
            assert!(embed_url(id).is_none());
        }
    }
}
