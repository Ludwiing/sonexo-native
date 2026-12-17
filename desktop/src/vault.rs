//! Portable local profiles. V1 stores a version marker, 16-byte salt,
//! 12-byte nonce, encrypted JSON and the AES-GCM authentication tag.
use crate::{affinity::PRESETS, library::Profile, share};
use ring::{
    aead, digest, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    num::NonZeroU32,
    path::{Path, PathBuf},
};

const MAGIC: &[u8; 8] = b"SONEXO\0\x01";
const HEADER: usize = MAGIC.len() + 16 + 12;
const LIMIT: usize = 64 * 1024 * 1024;
const INVALID: &str = "Contraseña incorrecta o perfil dañado / Wrong password or damaged profile";
const CONFLICT: &str = "El perfil cambió. Vuelve a abrirlo. / Profile changed. Reopen it.";
const CRYPTO: &str = "Error de cifrado / Encryption failed";
type Result<T> = std::result::Result<T, String>;

pub struct Vault {
    path: PathBuf,
    salt: [u8; 16],
    key: aead::LessSafeKey,
    revision: digest::Digest,
}

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    SystemRandom::new().fill(&mut bytes).map_err(|_| CRYPTO)?;
    Ok(bytes)
}

fn derive(password: &str, salt: &[u8]) -> Result<aead::LessSafeKey> {
    if password.is_empty() {
        return Err("Se requiere contraseña / Password required".into());
    }
    let mut raw = [0u8; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(600_000).unwrap(),
        salt,
        password.as_bytes(),
        &mut raw,
    );
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, &raw).map_err(|_| CRYPTO)?;
    raw.fill(0);
    Ok(aead::LessSafeKey::new(key))
}

fn read(path: &Path) -> Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > LIMIT as u64 {
        return Err(INVALID.into());
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|f| f.take(LIMIT as u64 + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    if bytes.len() > LIMIT || bytes.len() < HEADER + 16 || !bytes.starts_with(MAGIC) {
        return Err(INVALID.into());
    }
    Ok(bytes)
}

fn create_new(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    let result = file.write_all(data).and_then(|_| file.sync_all());
    drop(file);
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}

// Never restore a path or a temporary playback URL supplied by another device.
fn portable(p: &mut Profile) {
    p.files.clear();
    for t in p
        .records
        .iter_mut()
        .chain(p.maps.iter_mut().flat_map(|m| &mut m.tracks))
    {
        t.preview.clear();
    }
    if p.weights.iter().all(|&w| w == 0) || p.weights.iter().any(|&w| w > 100) {
        p.weights = PRESETS[0]
    }
    p.lang = p.lang.min(4);
    p.language = p.language.min(2);
    p.volume = p.volume.clamp(0., 1.);
    p.maps.retain(|m| share::validate(m).is_ok());
}

impl Vault {
    pub fn create(path: PathBuf, password: &str, p: &Profile) -> Result<Self> {
        let salt = random()?;
        let key = derive(password, &salt)?;
        let mut vault = Self {
            path,
            salt,
            key,
            revision: digest::digest(&digest::SHA256, &[]),
        };
        let bytes = vault.encode(p)?;
        create_new(&vault.path, &bytes).map_err(|e| e.to_string())?;
        vault.revision = digest::digest(&digest::SHA256, &bytes);
        Ok(vault)
    }

    pub fn open(path: PathBuf, password: &str) -> Result<(Self, Profile)> {
        let mut bytes = read(&path)?;
        let revision = digest::digest(&digest::SHA256, &bytes);
        let (header, body) = bytes.split_at_mut(HEADER);
        let salt: [u8; 16] = header[8..24].try_into().map_err(|_| INVALID)?;
        let key = derive(password, &salt)?;
        let nonce = aead::Nonce::try_assume_unique_for_key(&header[24..]).map_err(|_| INVALID)?;
        let data = key
            .open_in_place(nonce, aead::Aad::from(&*header), body)
            .map_err(|_| INVALID)?;
        let mut profile: Profile = serde_json::from_slice(data).map_err(|_| INVALID)?;
        portable(&mut profile);
        Ok((
            Self {
                path,
                salt,
                key,
                revision,
            },
            profile,
        ))
    }

    fn encode(&self, p: &Profile) -> Result<Vec<u8>> {
        let mut copy = p.clone();
        portable(&mut copy);
        let mut body = serde_json::to_vec(&copy).map_err(|e| e.to_string())?;
        if body.len() > LIMIT - HEADER - 16 {
            return Err("Perfil demasiado grande / Profile too large".into());
        }
        let iv = random::<12>()?;
        let mut header = MAGIC.to_vec();
        header.extend_from_slice(&self.salt);
        header.extend_from_slice(&iv);
        self.key
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(iv),
                aead::Aad::from(&header),
                &mut body,
            )
            .map_err(|_| CRYPTO)?;
        header.extend(body);
        Ok(header)
    }

    pub fn write(&mut self, p: &Profile) -> Result<()> {
        let bytes = self.encode(p)?;
        // One exclusive staging file serializes app writers. Recheck the
        // on-disk revision immediately before replacing it in the same folder.
        let mut tmp = self.path.as_os_str().to_owned();
        tmp.push(".saving");
        let tmp = PathBuf::from(tmp);
        create_new(&tmp, &bytes).map_err(|e| e.to_string())?;
        let result = if read(&self.path).is_ok_and(|old| {
            digest::digest(&digest::SHA256, &old).as_ref() == self.revision.as_ref()
        }) {
            fs::rename(&tmp, &self.path).map_err(|e| e.to_string())
        } else {
            Err(CONFLICT.to_owned())
        };
        if result.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        result?;
        self.revision = digest::digest(&digest::SHA256, &bytes);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn temp() -> PathBuf {
        std::env::temp_dir().join(format!(
            "sonexo-{:x}.sonexo-profile",
            u128::from_le_bytes(random().unwrap())
        ))
    }
    const PASSWORD: &str = "Música en dos equipos";
    #[test]
    fn portable_roundtrip_and_conflict() {
        let path = temp();
        let mut profile = Profile {
            name: "Mi música".into(),
            lang: 20,
            weights: [0; 8],
            ..Default::default()
        };
        profile
            .files
            .insert("song".into(), "/private/song.wav".into());
        let mut first = Vault::create(path.clone(), PASSWORD, &profile).unwrap();
        let old = fs::read(&path).unwrap();
        let (mut second, p) = Vault::open(path.clone(), PASSWORD).unwrap();
        assert_eq!(p.name, profile.name);
        assert_eq!(p.lang, 4);
        assert_eq!(p.weights, PRESETS[0]);
        assert!(p.files.is_empty() && !profile.files.is_empty());
        profile.name = "Otro nombre".into();
        first.write(&profile).unwrap();
        let updated = fs::read(&path).unwrap();
        assert_ne!(&old[24..HEADER], &updated[24..HEADER]);
        assert_eq!(second.write(&p), Err(CONFLICT.into()));
        assert_eq!(fs::read(&path).unwrap(), updated);
        assert_eq!(
            Vault::open(path.clone(), PASSWORD).unwrap().1.name,
            profile.name
        );
        fs::remove_file(path).unwrap();
    }
    #[test]
    fn wrong_password_corruption_and_create_only() {
        let path = temp();
        let p = Profile::default();
        Vault::create(path.clone(), PASSWORD, &p).unwrap();
        assert!(Vault::create(path.clone(), "different", &p).is_err());
        assert!(Vault::open(path.clone(), "different").is_err());
        let mut bytes = fs::read(&path).unwrap();
        bytes[HEADER] ^= 1;
        fs::write(&path, &bytes).unwrap();
        assert!(Vault::open(path.clone(), PASSWORD).is_err());
        fs::write(&path, &bytes[..HEADER]).unwrap();
        assert!(Vault::open(path.clone(), PASSWORD).is_err());
        fs::remove_file(path).unwrap();
    }
}
