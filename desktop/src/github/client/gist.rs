//! The library in a secret gist. It needs no repository and no installation,
//! only the Gists permission granted when the user signs in. Revisions are
//! content digests, so stale writes are refused as for repository files.
use super::*;
use crate::github::sealed;
use std::collections::BTreeMap;

/// Description of the secret gist that holds the library.
pub(crate) const GIST: &str = "Sonexo Native library";
const README: &str = "sonexo.md";
const LIMIT: usize = 4_000_000;
/// Largest library that still fits in one gist file once sealed.
const PLAIN_LIMIT: usize = 700_000;

#[derive(Deserialize)]
pub(super) struct GistFile {
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    truncated: bool,
    #[serde(default)]
    size: usize,
}

#[derive(Deserialize)]
pub(super) struct Gist {
    id: String,
    #[serde(default)]
    description: Option<String>,
    public: bool,
    owner: Option<Account>,
    #[serde(default)]
    files: BTreeMap<String, GistFile>,
    #[serde(default)]
    created_at: String,
}

pub(super) fn valid(id: &str) -> bool {
    (20..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Revision of a gist file in the 40-hex form used for repository blobs.
pub(super) fn digest(bytes: &[u8]) -> String {
    let d = ring::digest::digest(&ring::digest::SHA256, bytes);
    d.as_ref()[..20]
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

impl Repo {
    pub(super) fn secret_gist(id: String) -> Self {
        Self {
            full_name: "Gist · Sonexo Native library".into(),
            id: 0,
            gist: Some(id),
        }
    }

    pub(crate) fn is_gist(&self) -> bool {
        self.gist.is_some()
    }
}

impl Session {
    fn own_gist(&self, gist: &Gist) -> bool {
        !gist.public
            && valid(&gist.id)
            && gist.description.as_deref() == Some(GIST)
            && gist.owner.as_ref().is_some_and(|o| o.id == self.id)
    }

    /// Find the oldest secret Sonexo gist, or create it, and offer it first.
    pub(super) fn find_gist(&mut self, stop: &AtomicBool) -> Result<(), Error> {
        let mut best: Option<Gist> = None;
        for page in 1..=MAX_PAGES {
            active(stop)?;
            let response = self.api.request(
                self.api
                    .client
                    .get(format!("{API}/gists?per_page=100&page={page}")),
            )?;
            if response.status().as_u16() != 200 {
                return Err(Error::Repository);
            }
            let list: Vec<Gist> = decode(response, LIMIT)?;
            let full = list.len() == 100;
            for gist in list {
                // Two computers may create one at once: keep the oldest.
                if self.own_gist(&gist)
                    && best.as_ref().is_none_or(|b| gist.created_at < b.created_at)
                {
                    best = Some(gist);
                }
            }
            if !full {
                break;
            }
        }
        let id = match best {
            Some(gist) => gist.id,
            None => self.create_gist(stop)?,
        };
        self.repos.insert(0, Repo::secret_gist(id));
        Ok(())
    }

    fn create_gist(&self, stop: &AtomicBool) -> Result<String, Error> {
        active(stop)?;
        let body = serde_json::json!({
            "description": GIST,
            "public": false,
            "files": {README: {"content":
                "Sonexo Native keeps your library here. Do not edit these files by hand."}},
        });
        let response = self
            .api
            .request(self.api.client.post(format!("{API}/gists")).json(&body))?;
        if response.status().as_u16() != 201 {
            return Err(Error::Repository);
        }
        let gist: Gist = decode(response, LIMIT)?;
        if !self.own_gist(&gist) {
            return Err(Error::Invalid);
        }
        Ok(gist.id)
    }

    /// The gist as it is now, or None when it was deleted.
    fn fetch_gist(&self, repo: &Repo) -> Result<Option<Gist>, Error> {
        let id = repo
            .gist
            .as_deref()
            .filter(|id| valid(id))
            .ok_or(Error::Invalid)?;
        if !self.repos.contains(repo) {
            return Err(Error::Repository);
        }
        let response = self
            .api
            .request(self.api.client.get(format!("{API}/gists/{id}")))?;
        if response.status().as_u16() == 404 {
            return Ok(None);
        }
        let gist: Gist = decode(response, LIMIT)?;
        // Never use a gist that became public or changed hands.
        if gist.id != id || !self.own_gist(&gist) {
            return Err(Error::Repository);
        }
        Ok(Some(gist))
    }

    /// The stored text of a gist file and its revision.
    fn stored(gist: &Gist, name: &str) -> Result<Option<(String, String)>, Error> {
        let Some(file) = gist.files.get(name) else {
            return Ok(None);
        };
        if file.truncated || file.size > MAX_BYTES {
            return Err(Error::TooLarge);
        }
        let content = file
            .content
            .clone()
            .filter(|c| !c.is_empty())
            .ok_or(Error::Invalid)?;
        Ok(Some((digest(content.as_bytes()), content)))
    }

    /// A gist file opened with this computer's key. The revision is that of
    /// the sealed text, so writes compare against what GitHub holds.
    fn gist_file(&self, gist: &Gist, name: &str) -> Result<Option<Remote>, Error> {
        let Some((sha, content)) = Self::stored(gist, name)? else {
            return Ok(None);
        };
        let bytes = if sealed::is_sealed(content.as_bytes()) {
            let key = self.key.as_ref().ok_or(Error::Locked)?;
            match key.open(name, content.as_bytes()) {
                Ok(plain) => plain,
                Err(sealed::Open::OtherKey) => return Err(Error::Locked),
                Err(_) => return Err(Error::Invalid),
            }
        } else {
            // Plain text from a build before sealing; sealed on next write.
            content.into_bytes()
        };
        Ok(Some(Remote { bytes, sha }))
    }

    fn patch_gist(&self, repo: &Repo, files: serde_json::Value) -> Result<(), Error> {
        let id = repo.gist.as_deref().ok_or(Error::Invalid)?;
        let body = serde_json::json!({ "files": files });
        let response = self.api.request(
            self.api
                .client
                .patch(format!("{API}/gists/{id}"))
                .json(&body),
        )?;
        match response.status().as_u16() {
            200 => Ok(()),
            404 => Err(Error::Repository),
            _ => Err(Error::Invalid),
        }
    }

    pub(super) fn load_gist(&self, repo: &Repo, name: &str) -> Result<Option<Remote>, Error> {
        if !matches!(name, FILE | SETTINGS) {
            return Err(Error::Invalid);
        }
        match self.fetch_gist(repo)? {
            Some(gist) => self.gist_file(&gist, name),
            None => Ok(None),
        }
    }

    pub(super) fn save_gist(
        &self,
        repo: &Repo,
        name: &str,
        bytes: &[u8],
        expected: Option<&str>,
        stop: &AtomicBool,
    ) -> Result<String, Error> {
        active(stop)?;
        if !matches!(name, FILE | SETTINGS) || bytes.is_empty() {
            return Err(Error::Invalid);
        }
        // Sealing adds a third in Base64; GitHub truncates files over 1 MB.
        if bytes.len() > PLAIN_LIMIT {
            return Err(Error::TooLarge);
        }
        // Never upload the library in the clear.
        let key = self.key.as_ref().ok_or(Error::Locked)?;
        let text = key.seal(name, bytes).ok_or(Error::Invalid)?;
        let gist = self.fetch_gist(repo)?.ok_or(Error::Repository)?;
        // Compare and write, as with a repository file's SHA.
        let current = Self::stored(&gist, name)?.map(|(sha, _)| sha);
        if current.as_deref() != expected {
            return Err(Error::Conflict);
        }
        active(stop)?;
        self.patch_gist(repo, serde_json::json!({ name: { "content": text } }))?;
        Ok(digest(text.as_bytes()))
    }

    pub(super) fn delete_gist(
        &self,
        repo: &Repo,
        name: &str,
        sha: &str,
        stop: &AtomicBool,
    ) -> Result<(), Error> {
        let gist = self.fetch_gist(repo)?.ok_or(Error::Conflict)?;
        if Self::stored(&gist, name)?.map(|(s, _)| s).as_deref() != Some(sha) {
            return Err(Error::Conflict);
        }
        active(stop)?;
        if name == FILE {
            // Removing the library removes the whole gist.
            let id = repo.gist.as_deref().ok_or(Error::Invalid)?;
            self.api
                .request(self.api.client.delete(format!("{API}/gists/{id}")))?;
            return Ok(());
        }
        self.patch_gist(repo, serde_json::json!({ name: null }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gist_revisions_are_stable_content_digests() {
        let a = digest(b"{\"songs\":[]}");
        assert_eq!(a.len(), 40);
        assert!(a.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(a, digest(b"{\"songs\":[]}"));
        assert_ne!(a, digest(b"{\"songs\":[1]}"));
        assert!(valid("aa5a315d61ae9438b18d"));
        assert!(!valid("../gists"));
        assert!(Repo::secret_gist("aa5a315d61ae9438b18d".into()).is_gist());
    }
}
