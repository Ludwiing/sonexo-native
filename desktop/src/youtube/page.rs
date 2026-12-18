//! Adapter for the official IFrame Player API. The iframe owns media, ads,
//! branding and controls. Only commands and playback state cross the bridge.
//!
//! A crossfade ("blend") opens a second official player next to the first.
//! Both stay fully visible, side by side, while one fades out and the other
//! fades in. The outgoing player is then removed.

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
<style>html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden}
#stage{display:flex;gap:8px;width:100%;height:100%}
#stage>*{flex:1 1 0;min-width:0;height:100%;border:0;display:block;background:#000}</style>
<div id="stage"><div id="player"></div></div>
<script>
'use strict';
let serial = 0, pending, expected = '@VIDEO@';
const send = data => window.webkit.messageHandlers.sonexo.postMessage(JSON.stringify({...data, serial}));
let player, start = true, volume = @VOLUME@, seek;
// Crossfade state: the player being faded out, the ramp length and timer.
let outgoing = null, ramp = 5, rampTimer = 0, count = 0;
const vars = {origin: '@ORIGIN@', playsinline: 1, controls: 1};
function setVolume() {
  if (!player || outgoing) return;
  player.setVolume(volume);
  if (volume && player.isMuted()) player.unMute();
}
function remove(p) {
  if (!p) return;
  const frame = p.getIframe && p.getIframe();
  const id = frame && frame.id;
  try { p.stopVideo(); } catch (e) {}
  try { p.destroy(); } catch (e) {}
  const left = id && document.getElementById(id);
  if (left) left.remove();
}
// End a crossfade now: the incoming player keeps playing at full volume.
function finishBlend() {
  if (rampTimer) clearInterval(rampTimer);
  rampTimer = 0;
  if (!outgoing) return;
  const old = outgoing;
  outgoing = null;
  remove(old);
  setVolume();
}
function startRamp() {
  if (rampTimer || !player || !outgoing) return;
  const from = player.getCurrentTime() || 0;
  rampTimer = setInterval(() => {
    if (!player || !outgoing) { finishBlend(); return; }
    // Media time, so pausing also pauses the crossfade.
    const f = Math.min(1, Math.max(0, ((player.getCurrentTime() || 0) - from) / ramp));
    player.setVolume(Math.round(volume * f));
    if (player.isMuted()) player.unMute();
    outgoing.setVolume(Math.round(volume * (1 - f)));
    if (f >= 1) {
      finishBlend();
      send({event: 'blended'});
    }
  }, 100);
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
  if (outgoing) outgoing.playVideo();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (player) player.pauseVideo();
    if (outgoing) outgoing.pauseVideo();
  } else startVisible();
});
function blend(video, seconds) {
  finishBlend();
  outgoing = player;
  player = null;
  expected = video;
  seek = undefined;
  start = true;
  ramp = Number.isFinite(seconds) ? Math.min(12, Math.max(1, seconds)) : 5;
  const div = document.createElement('div');
  div.id = 'player' + (++count);
  document.getElementById('stage').append(div);
  new YT.Player(div.id, {
    width: '100%', height: '100%', videoId: video, playerVars: vars,
    events: {
      onReady({target}) {
        player = target;
        if (pending) { finishBlend(); start = true; startVisible(); return; }
        target.setVolume(outgoing ? 0 : volume);
        if (target.isMuted()) target.unMute();
        if (!document.hidden) target.playVideo();
      },
      onStateChange: e => {
        if (e.target !== player) return;
        if (e.data === 1 && outgoing) startRamp();
        state(e.data, e.target);
      },
      onAutoplayBlocked: e => { if (!pending && e.target === player) send({event: 'blocked'}); },
      onError: e => {
        if (pending || e.target !== player) return;
        // Stop the old song as well, as a failed load would.
        if (outgoing) outgoing.pauseVideo();
        send({event: 'error', code: e.data});
      }
    }
  });
}
window.sonexo = ({cmd, value, serial: next, seconds}) => {
  const valid = typeof value === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(value)
      && Number.isSafeInteger(next) && next > serial;
  if (cmd === 'blend' && valid && player && !document.hidden) {
    serial = next;
    pending = undefined;
    blend(value, seconds);
    return;
  }
  if ((cmd === 'load' || cmd === 'blend') && valid) {
    finishBlend();
    serial = next;
    seek = undefined;
    pending = value;
    start = true;
    startVisible();
    return;
  }
  if (cmd === 'volume' && Number.isFinite(value)) {
    volume = Math.round(Math.min(100, Math.max(0, value)));
    setVolume();
  } else if (cmd === 'seek' && Number.isFinite(value) && value >= 0) {
    if (player && !document.hidden) player.seekTo(value, true);
    else seek = value;
  } else if (cmd === 'pause') {
    start = false;
    if (player) player.pauseVideo();
    if (outgoing) outgoing.pauseVideo();
  } else if (cmd === 'play') {
    start = true;
    startVisible();
  }
};
function state(code, target) {
  const event = ['ended', 'playing', 'paused', 'buffering'][code];
  if (!player || !event || pending || (target && target !== player)) return;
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
    width: '100%', height: '100%', videoId: '@VIDEO@', playerVars: vars,
    events: {
      onReady({target}) {
        player = target;
        send({event: 'ready'});
        setVolume();
        startVisible();
        setInterval(() => {
          if (player && player.getPlayerState() === YT.PlayerState.PLAYING) state(1);
        }, 300);
      },
      onStateChange: e => state(e.data, e.target),
      onAutoplayBlocked: e => { if (!pending && e.target === player) send({event: 'blocked'}); },
      onError: e => { if (!pending && e.target === player) send({event: 'error', code: e.data}); }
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
        assert!(page.contains(
            "videoId: '@VIDEO@'"
                .replace("@VIDEO@", "Abc-123_456")
                .as_str()
        ));
        assert!(page.contains("origin: 'https://io.github.ludwiing.sonexo-native'"));
        assert!(page.contains("volume = 100"));
        for id in ["</script>xx", "'+alert(1)+", "https://youtu.be/Abc-123_456"] {
            let error = html(id, 30);
            assert!(!error.contains("iframe_api"));
            assert!(error.contains(r#""code":2"#));
        }
    }

    #[test]
    fn crossfade_keeps_both_official_players_visible_and_the_bridge_unchanged() {
        let page = html("Abc-123_456", 70);
        // Both iframes share the stage side by side; neither is hidden.
        assert!(page.contains("#stage{display:flex"));
        assert!(!page.contains("display:none") && !page.contains("opacity"));
        assert!(page.contains("cmd === 'blend'") && page.contains("event: 'blended'"));
        // GTK and Windows rewrite exactly these strings.
        assert_eq!(page.matches("JSON.stringify({...data, serial})").count(), 1);
        assert!(page.contains("window.webkit.messageHandlers.sonexo.postMessage"));
    }
}
