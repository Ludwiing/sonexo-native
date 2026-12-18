//! Publisher utility. Signing secrets are read only at runtime by this
//! separate binary and are never compiled into the desktop application.
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    digest::{digest, SHA256},
    rand::SystemRandom,
    signature::{Ed25519KeyPair, KeyPair, UnparsedPublicKey, ED25519},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    env,
    error::Error,
    fs::{DirBuilder, File, OpenOptions},
    io::{self, Read, Write},
    path::Path,
    process::ExitCode,
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
// The standalone signer in packaging/signer receives the desktop version
// from the release job. Builds of the desktop crate use their own version.
const VERSION: &str = match option_env!("SONEXO_SIGNER_VERSION") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};
const MAX_SIZE: u64 = 128 * 1024 * 1024;
const USAGE: &str = "sonexo-release keygen USUARIO/REPO CARPETA_PRIVADA_NUEVA\nsonexo-release sign CANAL_JSON CARPETA_DE_BINARIOS [ARCHIVO_CLAVE]\nSin ARCHIVO_CLAVE se usa la variable de entorno SONEXO_SIGNING_KEY.";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Channel {
    repository: String,
    public_key: String,
}

fn valid_repo(repo: &str) -> bool {
    let Some((owner, name)) = repo.split_once('/') else {
        return false;
    };
    (1..=39).contains(&owner.len())
        && !owner.starts_with('-')
        && !owner.ends_with('-')
        && owner
            .bytes()
            .all(|x| x.is_ascii_alphanumeric() || x == b'-')
        && (1..=100).contains(&name.len())
        && !matches!(name, "." | "..")
        && name
            .bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"._-".contains(&x))
}

fn stable(v: &str) -> bool {
    v.split('.').count() == 3
        && v.split('.')
            .all(|s| s.parse::<u32>().is_ok_and(|n| n.to_string() == s))
}

fn read_file(path: &Path, limit: u64) -> io::Result<Vec<u8>> {
    let file = File::open(path)?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Archivo demasiado grande",
        ));
    }
    Ok(bytes)
}

fn write_new(path: &Path, bytes: &[u8], private: bool) -> io::Result<()> {
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(if private { 0o600 } else { 0o644 });
    }
    #[cfg(not(unix))]
    let _ = private;
    let mut f = opts.open(path)?;
    f.write_all(bytes)?;
    f.sync_all()
}

fn sha256_hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut hex = String::with_capacity(64);
    for x in digest(&SHA256, bytes).as_ref() {
        write!(hex, "{x:02x}").expect("writing to a String");
    }
    hex
}

fn keygen(repository: &str, dir: &Path) -> Result<()> {
    if !valid_repo(repository) {
        return Err("Indica el repositorio en formato USUARIO/REPO.".into());
    }
    let secret = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new())
        .map_err(|_| "No se pudo crear la clave.")?;
    let pair = Ed25519KeyPair::from_pkcs8(secret.as_ref())
        .map_err(|_| "No se pudo verificar la clave creada.")?;
    let channel = Channel {
        repository: repository.to_owned(),
        public_key: STANDARD.encode(pair.public_key().as_ref()),
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        DirBuilder::new().mode(0o700).create(dir)?;
    }
    #[cfg(not(unix))]
    DirBuilder::new().create(dir)?;
    write_new(&dir.join(".gitignore"), b"*\n", true)?;
    write_new(
        &dir.join("sonexo-signing-key.txt"),
        STANDARD.encode(secret.as_ref()).as_bytes(),
        true,
    )?;
    write_new(
        &dir.join("Sonexo-channel.json"),
        &serde_json::to_vec_pretty(&channel)?,
        false,
    )?;
    println!(
        "Canal público creado para {repository}.\nSONEXO_PUBLIC_KEY={}",
        channel.public_key
    );
    println!("SHA-256  {}", sha256_hex(pair.public_key().as_ref()));
    println!("Guarda sonexo-signing-key.txt en privado y conserva una copia de seguridad.");
    Ok(())
}

fn is_pe64(b: &[u8]) -> bool {
    if !b.starts_with(b"MZ") || b.len() < 64 {
        return false;
    }
    let offset = u32::from_le_bytes(b[60..64].try_into().unwrap()) as usize;
    b.get(offset..).is_some_and(|pe| {
        pe.starts_with(b"PE\0\0\x64\x86") && pe.get(24..26) == Some(&[0x0b, 0x02])
    })
}

fn is_elf64(b: &[u8]) -> bool {
    b.starts_with(b"\x7fELF\x02\x01") && b.get(18..20) == Some(&[62, 0])
}

// Reject accidental cross-channel packaging. CI separately builds and tests
// both assets directly from the tag before handing them to the signer.
fn asset(bytes: &[u8], windows: bool, channel: &Channel) -> Result<Value> {
    if bytes.len() as u64 > MAX_SIZE
        || !(if windows {
            is_pe64(bytes)
        } else {
            is_elf64(bytes)
        })
    {
        return Err(
            "Se esperaba un ejecutable x64 de la plataforma indicada, de hasta 128 MiB.".into(),
        );
    }
    for needle in [
        channel.repository.as_str(),
        channel.public_key.as_str(),
        VERSION,
    ] {
        if needle.is_empty() || !bytes.windows(needle.len()).any(|w| w == needle.as_bytes()) {
            return Err("El ejecutable no corresponde a este canal o versión. Revisa SONEXO_REPOSITORY y SONEXO_PUBLIC_KEY al compilar.".into());
        }
    }
    let sha256 = sha256_hex(bytes);
    Ok(json!({"size": bytes.len(), "sha256": sha256}))
}

fn envelope(
    channel: &Channel,
    key: &Ed25519KeyPair,
    notes: &str,
    windows: Value,
    linux: Value,
) -> Result<Vec<u8>> {
    envelope_checks(channel, key, notes)?;
    seal(
        channel,
        key,
        json!({
            "format":1, "app":"sonexo-native", "repository":channel.repository,
            "version":VERSION, "notes":notes, "windows_x64":windows, "linux_x64":linux,
        }),
    )
}

// A separate manifest for the macOS bundle. Windows and Linux 0.4/0.5
// reject unknown fields in sonexo-update.json, so it cannot grow a Mac entry.
fn is_zip(b: &[u8]) -> bool {
    b.starts_with(b"PK\x03\x04") && b.len() as u64 <= MAX_SIZE
}

fn mac_envelope(
    channel: &Channel,
    key: &Ed25519KeyPair,
    notes: &str,
    zip: &[u8],
) -> Result<Vec<u8>> {
    if !is_zip(zip) {
        return Err("Se esperaba el ZIP de Sonexo.app, de hasta 128 MiB.".into());
    }
    envelope_checks(channel, key, notes)?;
    seal(
        channel,
        key,
        json!({
            "format":1, "app":"sonexo-native", "platform":"macos-aarch64",
            "repository":channel.repository, "version":VERSION, "notes":notes,
            "macos_aarch64":{"size": zip.len(), "sha256": sha256_hex(zip)},
        }),
    )
}

fn envelope_checks(channel: &Channel, key: &Ed25519KeyPair, notes: &str) -> Result<()> {
    if !valid_repo(&channel.repository)
        || channel.public_key != STANDARD.encode(key.public_key().as_ref())
    {
        return Err("La clave de firma no corresponde al canal.".into());
    }
    if !stable(VERSION)
        || notes.len() > 1500
        || notes
            .chars()
            .any(|x| x.is_control() && !matches!(x, '\n' | '\r' | '\t'))
    {
        return Err("Usa versión estable X.Y.Z y notas de hasta 1500 bytes UTF-8.".into());
    }
    Ok(())
}

fn seal(channel: &Channel, key: &Ed25519KeyPair, payload: Value) -> Result<Vec<u8>> {
    let data = serde_json::to_vec(&payload)?;
    let signature = key.sign(&data);
    UnparsedPublicKey::new(&ED25519, STANDARD.decode(&channel.public_key)?)
        .verify(&data, signature.as_ref())
        .map_err(|_| "Falló la verificación de la firma.")?;
    Ok(serde_json::to_vec(&json!({
        "payload": STANDARD.encode(data),
        "signature": STANDARD.encode(signature.as_ref())
    }))?)
}

fn sign(channel_path: &Path, dir: &Path, secret_path: Option<&Path>) -> Result<()> {
    let channel: Channel = serde_json::from_slice(&read_file(channel_path, 4096)?)?;
    let secret = if let Some(path) = secret_path {
        String::from_utf8(read_file(path, 4096)?).map_err(|_| "Formato de clave inválido.")?
    } else {
        env::var("SONEXO_SIGNING_KEY").map_err(|_| "Falta SONEXO_SIGNING_KEY.")?
    };
    let secret = STANDARD
        .decode(secret.trim())
        .map_err(|_| "Formato de clave inválido.")?;
    let key = Ed25519KeyPair::from_pkcs8(&secret)
        .map_err(|_| "Se requiere una clave Ed25519 PKCS#8 válida.")?;
    let notes = match read_file(Path::new("RELEASE_NOTES.txt"), 1500) {
        Ok(bytes) => String::from_utf8(bytes)?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => format!("Sonexo Native {VERSION}"),
        Err(e) => return Err(e.into()),
    };
    let windows = asset(
        &read_file(&dir.join("Sonexo.exe"), MAX_SIZE)?,
        true,
        &channel,
    )?;
    let linux = asset(
        &read_file(&dir.join("sonexo-native"), MAX_SIZE)?,
        false,
        &channel,
    )?;
    let manifest = envelope(&channel, &key, &notes, windows, linux)?;
    let zip = read_file(
        &dir.join(format!("Sonexo-Native-{VERSION}-macOS-AppleSilicon.zip")),
        MAX_SIZE,
    )?;
    let mac = mac_envelope(&channel, &key, &notes, &zip)?;
    write_new(&dir.join("sonexo-update.json"), &manifest, false)?;
    write_new(&dir.join("sonexo-update-macos.json"), &mac, false)?;
    println!(
        "Versión {VERSION} firmada y verificada para {}.",
        channel.repository
    );
    Ok(())
}

fn run() -> Result<()> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    match args.as_slice() {
        [cmd, repo, dir] if cmd == "keygen" => keygen(repo.to_str().ok_or(USAGE)?, Path::new(dir)),
        [cmd, channel, dir, rest @ ..] if cmd == "sign" && rest.len() <= 1 => sign(
            Path::new(channel),
            Path::new(dir),
            rest.first().map(Path::new),
        ),
        [cmd] if cmd == "--help" || cmd == "-h" => {
            println!("{USAGE}");
            Ok(())
        }
        _ => Err(USAGE.into()),
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn inputs_are_stable_and_scoped_to_one_github_repo() {
        assert!(valid_repo("Example-2/sonexo-rs"));
        for s in [
            "a/..",
            "-a/name",
            "a/b/c",
            "/xyz",
            "a/abc?ref=main",
            "owner/",
        ] {
            assert!(!valid_repo(s));
        }
        assert!(stable("1.0.12"));
        for s in ["1..2", "01.2.3", "1.2", "1.2.3-rc1", "v1.2.3"] {
            assert!(!stable(s));
        }
    }

    #[test]
    fn signed_bytes_are_bound_to_both_assets_and_channel() {
        let pair = Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap();
        let channel = Channel {
            repository: "test/project".into(),
            public_key: STANDARD.encode(pair.public_key().as_ref()),
        };
        let mut pe = vec![0; 96];
        pe[..2].copy_from_slice(b"MZ");
        pe[60] = 64;
        pe[64..70].copy_from_slice(b"PE\0\0\x64\x86");
        pe[88..90].copy_from_slice(&[0x0b, 0x02]);
        let mut elf = vec![0; 64];
        elf[..6].copy_from_slice(b"\x7fELF\x02\x01");
        elf[18] = 62;
        for b in [&mut pe, &mut elf] {
            assert!(asset(b, true, &channel).is_err());
            b.extend_from_slice(channel.repository.as_bytes());
            b.extend_from_slice(channel.public_key.as_bytes());
            b.extend_from_slice(VERSION.as_bytes());
        }
        let windows = asset(&pe, true, &channel).unwrap();
        let linux = asset(&elf, false, &channel).unwrap();
        assert_ne!(windows, linux);
        assert!(asset(&elf, true, &channel).is_err());
        let make = |key: &Ed25519KeyPair, notes: &str| {
            envelope(&channel, key, notes, windows.clone(), linux.clone())
        };
        assert!(make(&pair, &"é".repeat(751)).is_err());
        assert!(make(
            &Ed25519KeyPair::from_seed_unchecked(&[8; 32]).unwrap(),
            "test"
        )
        .is_err());
        let v: Value = serde_json::from_slice(&make(&pair, "Con órbitas").unwrap()).unwrap();
        let mut payload = STANDARD.decode(v["payload"].as_str().unwrap()).unwrap();
        let sig = STANDARD.decode(v["signature"].as_str().unwrap()).unwrap();
        let m: Value = serde_json::from_slice(&payload).unwrap();
        assert_eq!(m["linux_x64"], linux);
        assert_eq!(m["windows_x64"], windows);
        let public = UnparsedPublicKey::new(&ED25519, pair.public_key().as_ref());
        public.verify(&payload, &sig).unwrap();
        payload[0] ^= 1;
        assert!(public.verify(&payload, &sig).is_err());
    }

    #[test]
    fn the_mac_manifest_is_separate_and_bound_to_the_zip() {
        let pair = Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap();
        let channel = Channel {
            repository: "test/project".into(),
            public_key: STANDARD.encode(pair.public_key().as_ref()),
        };
        let zip = b"PK\x03\x04 Sonexo.app".to_vec();
        assert!(mac_envelope(&channel, &pair, "n", b"MZ not a zip").is_err());
        let other = Ed25519KeyPair::from_seed_unchecked(&[8; 32]).unwrap();
        assert!(mac_envelope(&channel, &other, "n", &zip).is_err());
        let v: Value =
            serde_json::from_slice(&mac_envelope(&channel, &pair, "n", &zip).unwrap()).unwrap();
        let payload = STANDARD.decode(v["payload"].as_str().unwrap()).unwrap();
        let m: Value = serde_json::from_slice(&payload).unwrap();
        assert_eq!(m["platform"], "macos-aarch64");
        assert_eq!(m["macos_aarch64"]["sha256"], sha256_hex(&zip));
        assert_eq!(m["macos_aarch64"]["size"], zip.len());
        assert!(m.get("linux_x64").is_none());
    }
}
