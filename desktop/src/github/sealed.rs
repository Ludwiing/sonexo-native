//! End-to-end encryption for the secret gist. Anyone with a gist's link can
//! read it, so its files are sealed with AES-128-GCM under a random key that
//! never leaves the user's computers: it lives in the system keychain and
//! travels as a link code typed once on each new computer.
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_128_GCM, NONCE_LEN},
    digest::{digest, SHA256},
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};

const FORMAT: &str = "sonexo-sealed-v1";
/// Crockford base32: no I, L, O or U, so the code reads aloud cleanly.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/// 16 key bytes and one check byte.
const CODE_BYTES: usize = 17;
const CODE_CHARS: usize = 28;

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Key([u8; 16]);

impl std::fmt::Debug for Key {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Key({})", self.id())
    }
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    sonexo: String,
    key: String,
    nonce: String,
    data: String,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Open {
    /// Plain text from an earlier build: readable as it is.
    NotSealed,
    /// Sealed with another key: this computer needs the link code.
    OtherKey,
    Damaged,
}

impl Key {
    pub(crate) fn generate() -> Option<Self> {
        let mut bytes = [0; 16];
        SystemRandom::new().fill(&mut bytes).ok()?;
        Some(Self(bytes))
    }

    /// Short public fingerprint stored beside the data to recognise the key.
    pub(crate) fn id(&self) -> String {
        digest(&SHA256, &self.0).as_ref()[..4]
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    fn check(bytes: &[u8]) -> u8 {
        digest(&SHA256, bytes).as_ref()[0]
    }

    /// The link code, for example `7Q2M-0KXA-…`, 28 characters in 7 groups.
    pub(crate) fn code(&self) -> String {
        let mut bytes = self.0.to_vec();
        bytes.push(Self::check(&self.0));
        let mut chars = String::new();
        let (mut buffer, mut bits) = (0u32, 0);
        for byte in bytes {
            buffer = (buffer << 8) | byte as u32;
            bits += 8;
            while bits >= 5 {
                bits -= 5;
                chars.push(ALPHABET[((buffer >> bits) & 31) as usize] as char);
            }
        }
        if bits > 0 {
            chars.push(ALPHABET[((buffer << (5 - bits)) & 31) as usize] as char);
        }
        chars
            .as_bytes()
            .chunks(4)
            .map(|c| std::str::from_utf8(c).unwrap_or_default())
            .collect::<Vec<_>>()
            .join("-")
    }

    /// Read a typed code. Spaces, dashes and case do not matter, and the
    /// look-alikes O, I and L count as 0, 1 and 1.
    pub(crate) fn parse(code: &str) -> Option<Self> {
        let mut values = Vec::new();
        for c in code.chars() {
            let c = match c.to_ascii_uppercase() {
                ' ' | '-' => continue,
                'O' => '0',
                'I' | 'L' => '1',
                c => c,
            };
            values.push(ALPHABET.iter().position(|&a| a as char == c)? as u32);
        }
        if values.len() != CODE_CHARS {
            return None;
        }
        let mut bytes = Vec::new();
        let (mut buffer, mut bits) = (0u32, 0);
        for v in values {
            buffer = (buffer << 5) | v;
            bits += 5;
            if bits >= 8 {
                bits -= 8;
                bytes.push((buffer >> bits) as u8);
            }
        }
        if bytes.len() != CODE_BYTES || buffer & ((1 << bits) - 1) != 0 {
            return None;
        }
        let key: [u8; 16] = bytes[..16].try_into().ok()?;
        (bytes[16] == Self::check(&key)).then_some(Self(key))
    }

    fn cipher(&self) -> Option<LessSafeKey> {
        Some(LessSafeKey::new(
            UnboundKey::new(&AES_128_GCM, &self.0).ok()?,
        ))
    }

    /// Seal `plain` for the gist file `name`. The name is authenticated, so
    /// the library and the settings cannot be swapped.
    pub(crate) fn seal(&self, name: &str, plain: &[u8]) -> Option<String> {
        let mut nonce = [0; NONCE_LEN];
        SystemRandom::new().fill(&mut nonce).ok()?;
        let mut data = plain.to_vec();
        self.cipher()?
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(name.as_bytes()),
                &mut data,
            )
            .ok()?;
        serde_json::to_string(&Envelope {
            sonexo: FORMAT.into(),
            key: self.id(),
            nonce: STANDARD.encode(nonce),
            data: STANDARD.encode(data),
        })
        .ok()
    }

    pub(crate) fn open(&self, name: &str, text: &[u8]) -> Result<Vec<u8>, Open> {
        let envelope = envelope(text).ok_or(Open::NotSealed)?;
        if envelope.key != self.id() {
            return Err(Open::OtherKey);
        }
        let nonce: [u8; NONCE_LEN] = STANDARD
            .decode(&envelope.nonce)
            .ok()
            .and_then(|n| n.try_into().ok())
            .ok_or(Open::Damaged)?;
        let mut data = STANDARD.decode(&envelope.data).map_err(|_| Open::Damaged)?;
        let plain = self
            .cipher()
            .ok_or(Open::Damaged)?
            .open_in_place(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(name.as_bytes()),
                &mut data,
            )
            .map_err(|_| Open::Damaged)?;
        Ok(plain.to_vec())
    }
}

fn envelope(text: &[u8]) -> Option<Envelope> {
    serde_json::from_slice::<Envelope>(text)
        .ok()
        .filter(|e| e.sonexo == FORMAT)
}

/// Whether a stored file is sealed, whatever the key.
pub(crate) fn is_sealed(text: &[u8]) -> bool {
    envelope(text).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sealed_library_opens_only_with_its_key_and_file_name() {
        let key = Key::generate().unwrap();
        let sealed = key.seal("library.json", b"{\"songs\":[1]}").unwrap();
        assert!(is_sealed(sealed.as_bytes()));
        assert!(!sealed.contains("songs"));
        assert_eq!(
            key.open("library.json", sealed.as_bytes()).unwrap(),
            b"{\"songs\":[1]}"
        );
        assert_eq!(
            key.open("settings.json", sealed.as_bytes()),
            Err(Open::Damaged)
        );
        let other = Key::generate().unwrap();
        assert_eq!(
            other.open("library.json", sealed.as_bytes()),
            Err(Open::OtherKey)
        );
        assert_eq!(
            key.open("library.json", b"{\"songs\":[]}"),
            Err(Open::NotSealed)
        );
        // Every seal uses a fresh nonce.
        assert_ne!(
            sealed,
            key.seal("library.json", b"{\"songs\":[1]}").unwrap()
        );
    }

    #[test]
    fn the_link_code_round_trips_and_rejects_typos() {
        for _ in 0..50 {
            let key = Key::generate().unwrap();
            let code = key.code();
            assert_eq!(code.len(), 34, "{code}");
            assert_eq!(code.matches('-').count(), 6);
            assert_eq!(Key::parse(&code), Some(key.clone()));
            let typed = code.to_lowercase().replace('-', " ");
            assert_eq!(Key::parse(&typed), Some(key.clone()));
            // One wrong character is caught by the check byte or the padding.
            let mut wrong: Vec<char> = code.chars().collect();
            wrong[0] = if wrong[0] == 'A' { 'B' } else { 'A' };
            let wrong: String = wrong.into_iter().collect();
            assert_ne!(Key::parse(&wrong), Some(key));
        }
        assert_eq!(Key::parse("not a code"), None);
    }
}
