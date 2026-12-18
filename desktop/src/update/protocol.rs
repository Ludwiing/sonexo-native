//! Signed manifests cannot select a new key, repository or download URL.
//! A first installation validates the publisher separately before pinning.
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use ring::{digest, signature};
use serde::{Deserialize, Serialize};

pub const CURRENT: &str = env!("CARGO_PKG_VERSION");

pub(super) fn valid_repo(value: &str) -> bool {
    let Some((org, name)) = value.split_once('/') else {
        return false;
    };
    (1..=39).contains(&org.len())
        && (1..=100).contains(&name.len())
        && !org.starts_with('-')
        && !org.ends_with('-')
        && org.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        && !matches!(name, "." | "..")
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}
pub(super) fn version(s: &str) -> Result<[u32; 3], String> {
    let err = || "La versión debe tener tres números, por ejemplo 0.4.1.".to_owned();
    let mut fields = s.split('.');
    let mut out = [0; 3];
    for slot in &mut out {
        let part = fields.next().ok_or_else(err)?;
        if (part.len() > 1 && part.starts_with('0')) || !part.bytes().all(|c| c.is_ascii_digit()) {
            return Err(err());
        }
        *slot = part.parse().map_err(|_| err())?;
    }
    if fields.next().is_some() {
        return Err(err());
    }
    Ok(out)
}
fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(2 * bytes.len());
    for byte in bytes {
        write!(out, "{byte:02x}").unwrap();
    }
    out
}
pub(super) fn hash(bytes: &[u8]) -> String {
    hex(digest::digest(&digest::SHA256, bytes).as_ref())
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Channel {
    pub repository: String,
    pub public_key: String,
}
impl Channel {
    fn key(&self) -> Result<Vec<u8>, String> {
        B64.decode(&self.public_key)
            .ok()
            .filter(|v| v.len() == 32 && v.iter().any(|&b| b != 0))
            .ok_or_else(|| "La clave pública de actualizaciones no es válida.".into())
    }
    pub fn validated(self) -> Result<Self, String> {
        if !valid_repo(&self.repository) {
            return Err("El repositorio del canal no es válido.".into());
        }
        self.key()?;
        Ok(self)
    }
    pub fn fingerprint(&self) -> String {
        self.key().map(|key| hash(&key)).unwrap_or_default()
    }
    pub fn embedded() -> Result<Option<Self>, String> {
        match (
            option_env!("SONEXO_REPOSITORY"),
            option_env!("SONEXO_PUBLIC_KEY"),
        ) {
            (Some(repo), Some(key)) => {
                let (repo, key) = std::hint::black_box((repo, key));
                Self {
                    repository: repo.into(),
                    public_key: key.into(),
                }
                .validated()
                .map(Some)
            }
            (None, None) => Ok(None),
            _ => Err("Configuración del canal de actualizaciones incompleta.".into()),
        }
    }
    /// The signed payload of a manifest envelope.
    fn open(&self, bytes: &[u8]) -> Result<Vec<u8>, String> {
        let invalid = || "El manifiesto de actualización no es válido.".to_owned();
        if bytes.len() > 16 * 1024 {
            return Err(invalid());
        }
        let envelope: Envelope = serde_json::from_slice(bytes).map_err(|_| invalid())?;
        let data = B64.decode(envelope.payload).map_err(|_| invalid())?;
        let sig = B64.decode(envelope.signature).map_err(|_| invalid())?;
        signature::UnparsedPublicKey::new(&signature::ED25519, self.key()?)
            .verify(&data, &sig)
            .map_err(|_| {
                "Firma de actualización incorrecta. Se ha rechazado la descarga.".to_owned()
            })?;
        Ok(data)
    }
    /// The signed Mac bundle of exactly `expected`, published next to the
    /// Windows and Linux manifest from 0.5.6.
    #[cfg(any(test, target_os = "macos"))]
    pub fn check_mac(&self, bytes: &[u8], expected: &str) -> Result<MacRelease, String> {
        let invalid = || "El manifiesto de actualización no es válido.".to_owned();
        let data = self.open(bytes)?;
        let release: MacRelease = serde_json::from_slice(&data).map_err(|_| invalid())?;
        if release.app != "sonexo-native"
            || release.format != 1
            || release.platform != "macos-aarch64"
            || release.repository != self.repository
            || release.version != expected
            || release.notes.len() > 1500
            || !release.macos_aarch64.valid()
        {
            return Err(invalid());
        }
        version(&release.version)?;
        Ok(release)
    }
    pub fn check(&self, bytes: &[u8]) -> Result<Option<Release>, String> {
        let invalid = || "El manifiesto de actualización no es válido.".to_owned();
        let data = self.open(bytes)?;
        let release: Release = serde_json::from_slice(&data).map_err(|_| invalid())?;
        if release.app != "sonexo-native"
            || release.format != 1
            || release.repository != self.repository
            || release.notes.len() > 1500
            || release
                .notes
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\n' | '\t' | '\r'))
            || !release.linux_x64.valid()
            || !release.windows_x64.valid()
        {
            return Err(invalid());
        }
        if !cfg!(all(
            target_arch = "x86_64",
            any(target_os = "windows", target_os = "linux")
        )) {
            return Err("Este canal solo admite Windows y Linux x64.".into());
        }
        Ok((version(&release.version)? > version(CURRENT)?).then_some(release))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    payload: String,
    signature: String,
}
#[derive(Deserialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub(super) struct Asset {
    pub size: u64,
    sha256: String,
}
impl Asset {
    fn valid(&self) -> bool {
        (1..=128 * 1024 * 1024).contains(&self.size)
            && self.sha256.len() == 64
            && self
                .sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    }
    pub fn verify(&self, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() as u64 != self.size || hash(bytes) != self.sha256 {
            Err("El archivo no coincide con la versión firmada. Se descartó la descarga.".into())
        } else {
            Ok(())
        }
    }
}
#[derive(Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub(super) struct Release {
    app: String,
    format: u8,
    pub repository: String,
    pub version: String,
    pub notes: String,
    windows_x64: Asset,
    linux_x64: Asset,
}
#[cfg(any(test, target_os = "macos"))]
#[derive(Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub(super) struct MacRelease {
    app: String,
    format: u8,
    platform: String,
    pub repository: String,
    pub version: String,
    pub notes: String,
    pub macos_aarch64: Asset,
}
impl Release {
    pub fn asset(&self) -> &Asset {
        if cfg!(windows) {
            &self.windows_x64
        } else {
            &self.linux_x64
        }
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use serde_json::json;
    pub(in crate::update) fn signed(v: &str, repo: &str, fixture: &[u8]) -> (Channel, Vec<u8>) {
        let rng = ring::rand::SystemRandom::new();
        let pk = Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let key = Ed25519KeyPair::from_pkcs8(pk.as_ref()).unwrap();
        let channel = Channel {
            repository: "example/sonexo".into(),
            public_key: B64.encode(key.public_key()),
        };
        let asset = json!({"size":fixture.len(),"sha256":hash(fixture)});
        let doc = serde_json::to_vec(
            &json!({"app":"sonexo-native","format":1,"version":v,"repository":repo,
            "notes":"Datos de prueba","linux_x64":asset,"windows_x64":asset}),
        )
        .unwrap();
        let sig = key.sign(&doc);
        (
            channel,
            serde_json::to_vec(&json!({"payload":B64.encode(doc),"signature":B64.encode(sig)}))
                .unwrap(),
        )
    }
    #[test]
    fn canonical_channels_and_versions_only() {
        for repo in [
            "../repo", "a/b/c", "url/@bad", "ok/a?#", "ok/..", "owner/", "/app", "-org/app",
            "org /app", "one/%2f",
        ] {
            assert!(!valid_repo(repo))
        }
        assert!(valid_repo("user-name/Sonexo_native.1"));
        assert!(version("1.10.2").unwrap() > version("1.9.99").unwrap());
        for v in [
            "1.02.3",
            "v1.0.1",
            "1.0.0-beta",
            "1.0.0/../user",
            "1.+2.3",
            "1.1",
            "1.0.0.0",
            "2.99.9999999999999",
        ] {
            assert!(version(v).is_err())
        }
    }
    #[test]
    fn version_and_publisher_are_authenticated() {
        let (a, signed_a) = signed("99.0.0", "example/sonexo", b"bin");
        let (b, _) = signed("99.0.0", "example/sonexo", b"bin");
        let new = a.check(&signed_a).unwrap().unwrap();
        assert!(b.check(&signed_a).is_err());
        assert!(new.asset().verify(b"bin").is_ok());
        assert!(new.asset().verify(b"bit").is_err());
        assert!(new.asset().verify(b"bi").is_err());
        let (c, bad) = signed("99.0.0", "example/other", b"bin");
        assert!(c.check(&bad).is_err());
        let mut json: serde_json::Value = serde_json::from_slice(&signed_a).unwrap();
        json["payload"] = json!(B64.encode(b"tampered"));
        assert!(a.check(&serde_json::to_vec(&json).unwrap()).is_err());
        assert!(a.check(&vec![0; 16 * 1024 + 1]).is_err());
    }
    #[test]
    fn replay_does_not_trigger_install() {
        for v in ["0.0.0", CURRENT] {
            let (a, sig) = signed(v, "example/sonexo", b"bin");
            assert!(a.check(&sig).unwrap().is_none());
        }
    }
    #[test]
    fn the_mac_bundle_manifest_is_signed_and_names_one_version() {
        let rng = ring::rand::SystemRandom::new();
        let pk = Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let key = Ed25519KeyPair::from_pkcs8(pk.as_ref()).unwrap();
        let channel = Channel {
            repository: "example/sonexo".into(),
            public_key: B64.encode(key.public_key()),
        };
        let zip = b"PK\x03\x04 app";
        let make = |doc: serde_json::Value| {
            let doc = serde_json::to_vec(&doc).unwrap();
            let sig = key.sign(&doc);
            serde_json::to_vec(&json!({"payload":B64.encode(doc),"signature":B64.encode(sig)}))
                .unwrap()
        };
        let doc = json!({"app":"sonexo-native","format":1,"platform":"macos-aarch64",
            "version":"9.0.0","repository":"example/sonexo","notes":"n",
            "macos_aarch64":{"size":zip.len(),"sha256":hash(zip)}});
        let release = channel.check_mac(&make(doc.clone()), "9.0.0").unwrap();
        assert!(release.macos_aarch64.verify(zip).is_ok());
        assert!(release.macos_aarch64.verify(b"PK\x03\x04 bad").is_err());
        assert!(channel.check_mac(&make(doc.clone()), "9.0.1").is_err());
        for (field, bad) in [
            ("platform", json!("macos-x86_64")),
            ("repository", json!("example/other")),
            ("app", json!("other")),
        ] {
            let mut d = doc.clone();
            d[field] = bad;
            assert!(channel.check_mac(&make(d), "9.0.0").is_err(), "{field}");
        }
        // The Windows and Linux manifest is not a Mac manifest.
        let (other, signed) = signed("9.0.0", "example/sonexo", zip);
        assert!(other.check_mac(&signed, "9.0.0").is_err());
    }
}
