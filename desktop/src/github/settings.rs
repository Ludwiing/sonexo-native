//! Music-service and playback preferences that follow the GitHub account,
//! like the web profile keeps them with the Google account. Device-specific
//! values (renderer, files, offline mode, Google identity) never leave.
use crate::{affinity::Weights, library::Profile, youtube::Source};
use serde::{Deserialize, Serialize};

pub const MAX_BYTES: usize = 4 * 1024;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Player {
    /// Apple's preview or a linked local file.
    Preview,
    Youtube,
    YoutubeMusic,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    version: u8,
    github_user_id: u64,
    player: Player,
    autoplay: bool,
    different_artist: bool,
    volume: u8,
    affinity: Weights,
}

const INVALID: &str = "Preferencias no válidas / Invalid preferences";

impl Settings {
    pub fn from_profile(p: &Profile, owner: u64) -> Self {
        Self {
            version: 1,
            github_user_id: owner,
            player: match p.youtube_player {
                None => Player::Preview,
                Some(Source::YouTube) => Player::Youtube,
                Some(Source::Music) => Player::YoutubeMusic,
            },
            autoplay: p.youtube_continue,
            different_artist: p.different,
            volume: (p.volume.clamp(0., 1.) * 100.).round() as u8,
            affinity: p.weights,
        }
    }

    pub fn apply(&self, p: &mut Profile) {
        p.youtube_player = match self.player {
            Player::Preview => None,
            Player::Youtube => Some(Source::YouTube),
            Player::YoutubeMusic => Some(Source::Music),
        };
        p.youtube_continue = self.autoplay;
        p.different = self.different_artist;
        p.volume = self.volume as f32 / 100.;
        p.weights = self.affinity;
    }

    pub fn encode(&self) -> Vec<u8> {
        serde_json::to_vec(self).unwrap_or_default()
    }

    pub fn decode(bytes: &[u8], owner: u64) -> Result<Self, String> {
        if bytes.len() > MAX_BYTES {
            return Err(INVALID.into());
        }
        let s: Self = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
        if s.version != 1
            || owner == 0
            || s.github_user_id != owner
            || s.volume > 100
            || s.affinity.iter().any(|&w| w > 100)
            || s.affinity.iter().all(|&w| w == 0)
        {
            return Err(INVALID.into());
        }
        Ok(s)
    }

    /// Field by field: a value changed on this device since the snapshot
    /// wins, otherwise the remote value is taken.
    pub fn reconcile(local: &Self, remote: &Self, base: Option<&Self>) -> Self {
        let Some(base) = base else {
            // First sync on this device: the account's preferences win.
            return remote.clone();
        };
        fn pick<T: PartialEq + Copy>(l: T, r: T, b: T) -> T {
            if l != b {
                l
            } else {
                r
            }
        }
        Self {
            version: 1,
            github_user_id: local.github_user_id,
            player: pick(local.player, remote.player, base.player),
            autoplay: pick(local.autoplay, remote.autoplay, base.autoplay),
            different_artist: pick(
                local.different_artist,
                remote.different_artist,
                base.different_artist,
            ),
            volume: pick(local.volume, remote.volume, base.volume),
            affinity: pick(local.affinity, remote.affinity, base.affinity),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preferences_roundtrip_without_device_or_private_fields() {
        let mut p = Profile {
            youtube_player: Some(Source::Music),
            different: true,
            volume: 0.42,
            offline: true,
            ..Default::default()
        };
        p.files.insert("a".into(), "/private".into());
        let s = Settings::from_profile(&p, 9);
        let text = String::from_utf8(s.encode()).unwrap();
        assert!(!text.contains("private") && !text.contains("offline"));
        let back = Settings::decode(text.as_bytes(), 9).unwrap();
        assert!(back == s);
        let mut q = Profile::default();
        back.apply(&mut q);
        assert_eq!(q.youtube_player, Some(Source::Music));
        assert!(q.different && !q.offline && (q.volume - 0.42).abs() < 0.001);
        assert!(Settings::decode(text.as_bytes(), 10).is_err());
        assert!(Settings::decode(br#"{"version":1}"#, 9).is_err());
    }

    #[test]
    fn local_changes_win_field_by_field() {
        let p = Profile::default();
        let base = Settings::from_profile(&p, 1);
        let mut local = base.clone();
        local.player = Player::YoutubeMusic;
        let mut remote = base.clone();
        remote.volume = 10;
        remote.player = Player::Youtube;
        let merged = Settings::reconcile(&local, &remote, Some(&base));
        assert!(merged.player == Player::YoutubeMusic);
        assert_eq!(merged.volume, 10);
        assert!(Settings::reconcile(&local, &remote, None) == remote);
    }
}
