//! Sonexo TV v1 compatibility mode. The receiver owns the offer. Answer with
//! "map" to negotiate the existing screen/remote mailboxes instead of WebRTC.
use super::Status;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::blocking::Client;
use ring::{
    aead, digest, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::{json, Value};
use std::{fmt::Write, io::Read, num::NonZeroU32, time::Duration};
type Result<T> = std::result::Result<T, Status>;

struct Secret {
    seed: [u8; 32],
    key: aead::LessSafeKey,
}

fn derive(seed: &[u8], label: &str) -> digest::Digest {
    let mut ctx = digest::Context::new(&digest::SHA256);
    ctx.update(seed);
    ctx.update(label.as_bytes());
    ctx.finish()
}

impl Secret {
    fn new(pin: &str) -> Result<Self> {
        let mut seed = [0u8; 32];
        pbkdf2::derive(
            pbkdf2::PBKDF2_HMAC_SHA256,
            NonZeroU32::new(250_000).unwrap(),
            b"sonexo/tv/v1",
            pin.as_bytes(),
            &mut seed,
        );
        let raw = derive(&seed, "sdp");
        let key =
            aead::UnboundKey::new(&aead::AES_256_GCM, raw.as_ref()).map_err(|_| Status::Invalid)?;
        Ok(Self {
            seed,
            key: aead::LessSafeKey::new(key),
        })
    }
    fn address(&self, label: &str) -> String {
        let mut s = String::with_capacity(64);
        for byte in derive(&self.seed, label).as_ref() {
            write!(&mut s, "{byte:02x}").unwrap();
        }
        s
    }
    fn seal(&self, address: &str, text: &str) -> Result<String> {
        let mut iv = [0u8; 12];
        SystemRandom::new()
            .fill(&mut iv)
            .map_err(|_| Status::Invalid)?;
        let mut body = text.as_bytes().to_vec();
        self.key
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(iv),
                aead::Aad::from(address.as_bytes()),
                &mut body,
            )
            .map_err(|_| Status::Invalid)?;
        let mut packet = Vec::with_capacity(12 + body.len());
        packet.extend_from_slice(&iv);
        packet.extend(body);
        let encoded = URL_SAFE_NO_PAD.encode(packet);
        if encoded.len() > 48_000 {
            return Err(Status::Invalid);
        }
        Ok(encoded)
    }
    fn open(&self, address: &str, data: &str) -> Result<String> {
        if !(40..=48_000).contains(&data.len()) {
            return Err(Status::Invalid);
        }
        let mut packet = URL_SAFE_NO_PAD.decode(data).map_err(|_| Status::Invalid)?;
        let (iv, body) = packet.split_at_mut(12);
        let nonce = aead::Nonce::try_assume_unique_for_key(iv).map_err(|_| Status::Invalid)?;
        let decoded = self
            .key
            .open_in_place(nonce, aead::Aad::from(address.as_bytes()), body)
            .map_err(|_| Status::Invalid)?;
        String::from_utf8(decoded.to_vec()).map_err(|_| Status::Invalid)
    }
}

pub(super) trait Mailbox {
    fn exchange(&self, action: &str, key: &str, data: Option<&str>) -> Result<Option<String>>;
}
pub(super) fn client() -> Result<Client> {
    Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Sonexo-Native/0.1")
        .build()
        .map_err(|_| Status::Network)
}
impl Mailbox for Client {
    fn exchange(&self, action: &str, key: &str, data: Option<&str>) -> Result<Option<String>> {
        let mut body = json!({"action":action,"key":key});
        if let Some(d) = data {
            body["data"] = json!(d)
        }
        let res = self
            .post("https://www.sonexo.app/api/galaxy?tv=1")
            .header("Origin", "https://www.sonexo.app")
            .header("Cache-Control", "no-store")
            .json(&body)
            .send()
            .map_err(|_| Status::Network)?;
        if res.status().as_u16() == 409 {
            return Err(Status::Busy);
        }
        if !res.status().is_success() {
            return Err(Status::Network);
        }
        if !matches!(action, "read" | "poll") {
            return Ok(None);
        }
        let mut bytes = Vec::new();
        res.take(48_513)
            .read_to_end(&mut bytes)
            .map_err(|_| Status::Network)?;
        if bytes.len() > 48_512 {
            return Err(Status::Invalid);
        }
        let parsed: Value = serde_json::from_slice(&bytes).map_err(|_| Status::Invalid)?;
        match parsed.get("data") {
            Some(Value::Null) => Ok(None),
            Some(Value::String(s)) => Ok(Some(s.clone())),
            _ => Err(Status::Invalid),
        }
    }
}

pub(super) struct Relay<M: Mailbox> {
    client: M,
    secret: Secret,
    pending: Option<String>,
    outgoing: String,
    incoming: String,
    sent: u64,
    seen: u64,
}
impl<M: Mailbox> Relay<M> {
    pub(super) fn pair(
        client: M,
        pin: &str,
        mut cancelled: impl FnMut(u64) -> bool,
    ) -> Result<Self> {
        let secret = Secret::new(pin)?;
        let inbox = secret.address("offer");
        if cancelled(0) {
            return Err(Status::Idle);
        }
        let offer = match client.exchange("read", &inbox, None)? {
            Some(offer) => offer,
            None => {
                if cancelled(1200) {
                    return Err(Status::Idle);
                }
                client
                    .exchange("read", &inbox, None)?
                    .ok_or(Status::Missing)?
            }
        };
        // Authenticate the offer before replying. It can be a WebRTC session
        // description, but native map mode does not consume its network details.
        secret.open(&inbox, &offer)?;
        let pending = secret.address(&format!("answer:{offer}"));
        let answer = secret.seal(&pending, "map")?;
        let nonce = format!("{offer}:{answer}");
        let outgoing = secret.address(&format!("remote:{nonce}"));
        let incoming = secret.address(&format!("screen:{nonce}"));
        if cancelled(0) {
            return Err(Status::Idle);
        }
        client.exchange("put", &pending, Some(&answer))?;
        let mut relay = Self {
            secret,
            client,
            pending: Some(pending),
            outgoing,
            incoming,
            sent: 0,
            seen: 0,
        };
        relay.send("ready")?;
        Ok(relay)
    }
    pub(super) fn send(&mut self, text: &str) -> Result<()> {
        self.sent += 1;
        let data = self
            .secret
            .seal(&self.outgoing, &json!([self.sent, text]).to_string())?;
        self.client.exchange("frame", &self.outgoing, Some(&data))?;
        Ok(())
    }
    pub(super) fn poll(&mut self) -> Result<bool> {
        let Some(data) = self.client.exchange("poll", &self.incoming, None)? else {
            return if self.seen == 0 {
                Ok(false)
            } else {
                Err(Status::Ended)
            };
        };
        let payload = self.secret.open(&self.incoming, &data)?;
        let (n, text): (u64, String) =
            serde_json::from_str(&payload).map_err(|_| Status::Invalid)?;
        if n <= self.seen || n > 9_007_199_254_740_991 || text != "ready" {
            return Ok(false);
        }
        self.seen = n;
        self.remove_answer();
        Ok(true)
    }
    fn remove_answer(&mut self) {
        if let Some(addr) = self.pending.take() {
            let _ = self.client.exchange("remove", &addr, None);
        }
    }
}
impl<M: Mailbox> Drop for Relay<M> {
    fn drop(&mut self) {
        let _ = self.client.exchange("clear", &self.outgoing, None);
        self.remove_answer();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;
    #[test]
    fn accepts_browser_vector_and_authenticates_address() {
        // Fixed WebCrypto fixture from tv-link.js, with IV bytes 0..11.
        let key = Secret::new("0123456789").unwrap();
        let address = key.address("offer");
        assert_eq!(
            address,
            "6f4ef30091d60da3ad16e762f1baa56af42ceddced93a2071b9af8b1e51bf46a"
        );
        let data = "AAECAwQFBgcICQoLd-o2VHzbxZP24dwZ3HM_74lC0g";
        assert_eq!(key.open(&address, data).unwrap(), "map");
        assert!(key.open(&key.address("another"), data).is_err());
        assert!(key.open(&address, "").is_err());
    }
    #[derive(Default)]
    struct Memory(RefCell<HashMap<String, String>>);
    impl Mailbox for &Memory {
        fn exchange(&self, action: &str, key: &str, data: Option<&str>) -> Result<Option<String>> {
            let mut map = self.0.borrow_mut();
            match action {
                "put" if map.contains_key(key) => Err(Status::Busy),
                "put" | "frame" => {
                    map.insert(key.to_owned(), data.unwrap().to_owned());
                    Ok(None)
                }
                "remove" | "clear" => {
                    map.remove(key);
                    Ok(None)
                }
                "read" | "poll" => Ok(map.get(key).cloned()),
                _ => unreachable!(),
            }
        }
    }
    #[test]
    fn relay_rejects_repeat_and_cleans_up() {
        let client = Memory::default();
        let secret = Secret::new("9999912345").unwrap();
        let address = secret.address("offer");
        let offer = secret.seal(&address, "map").unwrap();
        (&client).exchange("put", &address, Some(&offer)).unwrap();
        let mut relay = Relay::pair(&client, "9999912345", |_| false).unwrap();
        let response = secret.address(&format!("answer:{offer}"));
        let answer = (&client)
            .exchange("read", &response, None)
            .unwrap()
            .unwrap();
        assert_eq!(secret.open(&response, &answer).unwrap(), "map");
        let screen = secret.address(&format!("screen:{offer}:{answer}"));
        let remote = secret.address(&format!("remote:{offer}:{answer}"));
        let ready = secret.seal(&screen, r#"[1,"ready"]"#).unwrap();
        (&client).exchange("frame", &screen, Some(&ready)).unwrap();
        assert!(relay.poll().unwrap());
        assert!(!relay.poll().unwrap());
        relay.send(r#"{"state":null}"#).unwrap();
        let data = (&client).exchange("poll", &remote, None).unwrap().unwrap();
        let frame: Value = serde_json::from_str(&secret.open(&remote, &data).unwrap()).unwrap();
        assert_eq!(frame, json!([2, r#"{"state":null}"#]));
        drop(relay);
        assert!(!client.0.borrow().contains_key(&remote));
        assert!(!client.0.borrow().contains_key(&response));
    }
}
