//! Optional Linux transport for the video in the user's browser. Use only
//! from a worker thread. Missing or ambiguous browser metadata disables it.
use super::Status;
use crate::services::video_id;
use std::{collections::HashMap, time::Duration};
use zbus::{
    blocking::{connection::Builder, fdo::DBusProxy, Connection, Proxy},
    names::OwnedUniqueName,
    zvariant::{OwnedObjectPath, OwnedValue},
};

const PATH: &str = "/org/mpris/MediaPlayer2";
const PLAYER: &str = "org.mpris.MediaPlayer2.Player";
const PROPERTIES: &str = "org.freedesktop.DBus.Properties";
type Fields = HashMap<String, OwnedValue>;

pub(super) struct Player {
    bus: Connection,
    owner: OwnedUniqueName,
    video: String,
    track: Option<OwnedObjectPath>,
}

fn browser(name: &str) -> bool {
    let Some(name) = name.strip_prefix("org.mpris.MediaPlayer2.") else {
        return false;
    };
    let (app, instance) = name.split_once('.').unwrap_or((name, ""));
    matches!(
        app,
        "firefox" | "firefox-esr" | "brave" | "brave-browser" | "chrome" | "chromium"
    ) && (instance.is_empty()
        || instance.strip_prefix("instance").is_some_and(|suffix| {
            suffix.bytes().any(|b| b.is_ascii_digit())
                && suffix.bytes().all(|b| b.is_ascii_digit() || b == b'_')
        }))
}

fn matches_video(metadata: &Fields, id: &str) -> bool {
    let Some(url) = metadata
        .get("xesam:url")
        .and_then(|v| <&str>::try_from(v).ok())
    else {
        return false;
    };
    let Some((host, path)) = url.strip_prefix("https://").and_then(|s| s.split_once('/')) else {
        return false;
    };
    matches!(
        host,
        "www.youtube.com" | "music.youtube.com" | "youtube.com" | "m.youtube.com"
    ) && matches!(path.split_once('?'), Some(("watch" | "watch/", _)))
        && !url.chars().any(char::is_control)
        && !url.contains(['\\', ' '])
        && !url.contains("&amp;")
        && video_id(url).as_deref() == Some(id)
}

// A well-known name can change hands. Resolve it to its unique D-Bus
// connection before reading metadata or sending a command. Never pick the
// first browser when more than one reports the same video.
fn unique_owner(bus: &Connection, id: &str) -> Option<OwnedUniqueName> {
    let daemon = DBusProxy::new(bus).ok()?;
    let mut found = None;
    for name in daemon
        .list_names()
        .ok()?
        .into_iter()
        .filter(|n| browser(n.as_str()))
    {
        let owner = daemon.get_name_owner(name.into()).ok()?;
        let value: OwnedValue = Proxy::new(bus, owner.as_str(), PATH, PROPERTIES)
            .ok()?
            .call("Get", &(PLAYER, "Metadata"))
            .ok()?;
        if matches_video(&Fields::try_from(value).ok()?, id) {
            if found.is_some() {
                return None;
            }
            found = Some(owner);
        }
    }
    found
}

struct Session {
    status: Status,
    track: Option<OwnedObjectPath>,
    can_pause: bool,
    can_play: bool,
}

fn session(mut fields: Fields, id: &str) -> Option<Session> {
    let mut metadata = Fields::try_from(fields.remove("Metadata")?).ok()?;
    if !matches_video(&metadata, id) {
        return None;
    }
    let playing = match <&str>::try_from(fields.get("PlaybackStatus")?).ok()? {
        "Playing" => true,
        "Paused" => false,
        _ => return None,
    };
    let track = metadata
        .remove("mpris:trackid")
        .and_then(|v| OwnedObjectPath::try_from(v).ok())
        .filter(|p| p.as_str() != "/org/mpris/MediaPlayer2/TrackList/NoTrack");
    let seconds = |v: &OwnedValue| {
        i64::try_from(v)
            .ok()
            .filter(|t| *t >= 0)
            .map(|t| t as f32 / 1_000_000.)
    };
    let duration = metadata
        .get("mpris:length")
        .and_then(seconds)
        .filter(|d| *d > 0.);
    let enabled = |key: &str| fields.get(key).and_then(|v| bool::try_from(v).ok()) == Some(true);
    let control = enabled("CanControl");
    Some(Session {
        status: Status {
            playing,
            position: fields.get("Position").and_then(seconds),
            duration,
            can_seek: control && enabled("CanSeek") && track.is_some() && duration.is_some(),
        },
        track,
        can_pause: control && enabled("CanPause"),
        can_play: control && enabled("CanPlay"),
    })
}

impl Player {
    pub(super) fn find(id: &str) -> Option<Self> {
        if video_id(id).as_deref() != Some(id) {
            return None;
        }
        let bus = Builder::session()
            .ok()?
            .method_timeout(Duration::from_millis(450))
            .build()
            .ok()?;
        let owner = unique_owner(&bus, id)?;
        let mut player = Self {
            bus,
            owner,
            video: id.into(),
            track: None,
        };
        player.track = player.snapshot()?.track;
        Some(player)
    }

    // GetAll directly avoids cached property values when a tab changes.
    fn snapshot(&self) -> Option<Session> {
        let props = Proxy::new(&self.bus, self.owner.as_str(), PATH, PROPERTIES).ok()?;
        session(props.call("GetAll", &(PLAYER,)).ok()?, &self.video)
    }

    fn current(&self) -> Option<Session> {
        if unique_owner(&self.bus, &self.video)? != self.owner {
            return None;
        }
        self.snapshot().filter(|s| s.track == self.track)
    }

    pub(super) fn read(&self) -> Option<Status> {
        Some(self.current()?.status)
    }

    pub(super) fn pause(&self, paused: bool) -> bool {
        let Some(s) = self.current() else {
            return false;
        };
        if paused != s.status.playing {
            return true;
        }
        let action = match paused {
            true if s.can_pause => "Pause",
            false if s.can_play => "Play",
            _ => return false,
        };
        self.bus
            .call_method(Some(self.owner.as_str()), PATH, Some(PLAYER), action, &())
            .is_ok()
    }

    pub(super) fn seek(&self, seconds: f32) -> bool {
        let Some(s) = self.current() else {
            return false;
        };
        let (Some(track), Some(duration)) = (s.track, s.status.duration) else {
            return false;
        };
        if !s.status.can_seek || !(0.0..duration).contains(&seconds) {
            return false;
        }
        // SetPosition carries the track ID so a compliant player can reject
        // a stale seek. Never send a relative Seek to an unidentified tab.
        let target = (f64::from(seconds) * 1_000_000.).round() as i64;
        self.bus
            .call_method(
                Some(self.owner.as_str()),
                PATH,
                Some(PLAYER),
                "SetPosition",
                &(track, target),
            )
            .is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use zbus::zvariant::{ObjectPath, Str};
    const ID: &str = "Abc-123_456";

    fn metadata(url: &str) -> Fields {
        Fields::from([("xesam:url".into(), Str::from(url.to_owned()).into())])
    }

    #[test]
    fn browser_name_and_explicit_watch_url_are_required() {
        for name in [
            "firefox.instance_1_42",
            "brave.instance123",
            "chromium.instance42",
        ] {
            assert!(browser(&format!("org.mpris.MediaPlayer2.{name}")));
        }
        for name in [
            "firefoxx",
            "chromium.other",
            "vlc",
            "brave.instance123.extra",
            "spotify",
        ] {
            assert!(!browser(&format!("org.mpris.MediaPlayer2.{name}")));
        }
        for url in [
            "https://www.youtube.com/watch?v=Abc-123_456&t=30",
            "https://music.youtube.com/watch?list=foo&v=Abc-123_456",
        ] {
            assert!(matches_video(&metadata(url), ID));
        }
        for url in [
            "http://youtube.com/watch?v=Abc-123_456",
            "https://www.youtube.com.example/watch?v=Abc-123_456",
            "https://user@youtube.com/watch?v=Abc-123_456",
            "https://www.youtube.com/embed/Abc-123_456",
            "https://www.youtube.com/watch?v=Abc-123_456&v=Abc-123_456",
            "https://www.youtube.com/watch?v=Abc-123_457",
            ID,
        ] {
            assert!(!matches_video(&metadata(url), ID));
        }
        assert!(!matches_video(&Fields::new(), ID));
    }

    #[test]
    fn only_current_media_and_supported_commands_are_reported() {
        let mut media = metadata("https://music.youtube.com/watch?v=Abc-123_456");
        media.insert("mpris:length".into(), 240_000_000_i64.into());
        let mut fields = Fields::from([
            ("Metadata".into(), media.clone().into()),
            ("PlaybackStatus".into(), Str::from("Paused").into()),
            ("CanControl".into(), true.into()),
            ("CanPlay".into(), true.into()),
            ("CanSeek".into(), true.into()),
            ("Position".into(), 12_500_000_i64.into()),
        ]);
        assert!(session(fields.clone(), "Abc-123_457").is_none());
        let s = session(fields.clone(), ID).unwrap();
        assert!(!s.status.playing && s.can_play && !s.can_pause);
        assert_eq!(
            (s.status.position, s.status.duration),
            (Some(12.5), Some(240.))
        );
        assert!(!s.status.can_seek);
        media.insert(
            "mpris:trackid".into(),
            ObjectPath::try_from("/track/1").unwrap().into(),
        );
        fields.insert("Metadata".into(), media.into());
        assert!(session(fields.clone(), ID).unwrap().status.can_seek);
        fields.insert("CanControl".into(), false.into());
        assert!(!session(fields.clone(), ID).unwrap().can_play);
        fields.insert("PlaybackStatus".into(), Str::from("Stopped").into());
        assert!(session(fields, ID).is_none());
    }
}
