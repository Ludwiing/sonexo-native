//! Adapter for the official IFrame Player API. The iframe owns media, ads,
//! branding and controls. Only commands and playback state cross the bridge.

// WebKit uses the application ID as the base URL and HTTPS Referer.
pub(super) const BASE: &str = "https://io.github.ludwiing.sonexo-native/";

pub(super) fn html(video: &str, volume: u8) -> String {
    // Only interpolate the literal 11-byte YouTube ID, never a submitted URL.
    if video.len() != 11
        || !video
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return r#"<script>window.webkit.messageHandlers.sonexo.postMessage('{"event":"error","code":2}')</script>"#.into();
    }
    PLAYER
        .replace("@ORIGIN@", BASE.trim_end_matches('/'))
        .replace("@VIDEO@", video)
        .replace("@VOLUME@", &volume.min(100).to_string())
}

const PLAYER: &str = r#"<!doctype html>
<meta charset="utf-8">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; frame-src https://www.youtube.com; style-src 'unsafe-inline'; base-uri 'none'">
<style>html,body,#player{margin:0;width:100%;height:100%;display:block;background:#000;border:0}</style>
<div id="player"></div>
<script>
'use strict';
let serial = 0, pending, expected = '@VIDEO@';
const send = data => window.webkit.messageHandlers.sonexo.postMessage(JSON.stringify({...data, serial}));
let player, start = true, volume = @VOLUME@, seek;
function setVolume() {
  player.setVolume(volume);
  if (volume && player.isMuted()) player.unMute();
}
function startVisible() {
  if (!player || !start || document.hidden) return;
  start = false;
  if (pending) {
    const video = pending;
    pending = undefined;
    expected = video;
    player.loadVideoById(video);
    return;
  }
  if (seek !== undefined) player.seekTo(seek, true);
  seek = undefined;
  player.playVideo();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && player) player.pauseVideo();
  else startVisible();
});
window.sonexo = ({cmd, value, serial: next}) => {
  if (cmd === 'load' && typeof value === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(value)
      && Number.isSafeInteger(next) && next > serial) {
    serial = next;
    seek = undefined;
    pending = value;
    start = true;
    startVisible();
    return;
  }
  if (cmd === 'volume' && Number.isFinite(value)) {
    volume = Math.round(Math.min(100, Math.max(0, value)));
    if (player) setVolume();
  } else if (cmd === 'seek' && Number.isFinite(value) && value >= 0) {
    if (player && !document.hidden) player.seekTo(value, true);
    else seek = value;
  } else if (cmd === 'pause') {
    start = false;
    if (player) player.pauseVideo();
  } else if (cmd === 'play') {
    start = true;
    startVisible();
  }
};
function state(code) {
  const event = ['ended', 'playing', 'paused', 'buffering'][code];
  if (!player || !event || pending) return;
  // loadVideoById is asynchronous. The old song may report one last state.
  if (serial > 0) {
    const current = new URL(player.getVideoUrl() || '/', 'https://www.youtube.com/').searchParams.get('v');
    if (current && current !== expected) return;
  }
  if (event === 'playing' && document.hidden) {
    player.pauseVideo();
    return;
  }
  send({event, position: player.getCurrentTime() || 0, duration: player.getDuration() || 0,
        volume: player.isMuted() ? 0 : player.getVolume()});
}
function onYouTubeIframeAPIReady() {
  new YT.Player('player', {
    width: '100%', height: '100%', videoId: '@VIDEO@',
    playerVars: {origin: '@ORIGIN@', playsinline: 1, controls: 1},
    events: {
      onReady({target}) {
        player = target;
        send({event: 'ready'});
        setVolume();
        startVisible();
        setInterval(() => {
          if (player.getPlayerState() === YT.PlayerState.PLAYING) state(1);
        }, 300);
      },
      onStateChange: e => state(e.data),
      onAutoplayBlocked: () => { if (!pending) send({event: 'blocked'}); },
      onError: e => { if (!pending) send({event: 'error', code: e.data}); }
    }
  });
}
</script>
<script src="https://www.youtube.com/iframe_api" onerror="send({event:'error',code:0})"></script>
"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embed_uses_a_fixed_origin_and_only_a_valid_literal_video_id() {
        let page = html("Abc-123_456", 255);
        assert!(page.contains("videoId: 'Abc-123_456'"));
        assert!(page.contains("origin: 'https://io.github.ludwiing.sonexo-native'"));
        assert!(page.contains("volume = 100"));
        for id in ["</script>xx", "'+alert(1)+", "https://youtu.be/Abc-123_456"] {
            let error = html(id, 30);
            assert!(!error.contains("iframe_api"));
            assert!(error.contains(r#""code":2"#));
        }
    }
}
