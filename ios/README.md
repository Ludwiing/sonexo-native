# iSonexo 0.6.0 for iPhone and iPad

The same IPA supports iOS and iPadOS 16 or later. iSonexo shares Sonexo Desktop’s Rust catalog, search and affinity engine. The mobile app has its own UIKit interface and release cycle.

## Install or upgrade

**Coming from 0.5.16?** Install 0.6.0 manually on each device. Back up imported audio and leave the existing app in place. Reuse your signing account and app ID. The base ID is `app.sonexo.ludwiing.isonexo`. If prompted to revoke a certificate used by another device, cancel and check your signing setup.

- **BariStore** on a supported device. Connect the loopback VPN. In BariStore, select the IPA from Files or add the [iSonexo source](https://raw.githubusercontent.com/Ludwiing/sonexo-native/ios-channel/apps.json) once the release is published. Confirm installation.
- **USB** on macOS or Linux. Extract the **iSonexo** artifact from a successful [mobile build](https://github.com/Ludwiing/sonexo-native/actions/workflows/ios.yml?query=branch%3Aios-native). Keep the IPA, checksum and scripts together. Install [xtool](https://github.com/xtool-org/xtool/releases) 1.25.1 or later. Linux needs usbmuxd. Connect one unlocked device, trust the computer and run `bash install.sh --login` in the extracted folder. Later installations use `bash install.sh`. On Linux, `bash Instalar-iSonexo-Linux.sh` can fetch and verify xtool when absent.

Your installer signs and provisions the IPA for your device. Enable Developer Mode and trust your own developer profile if prompted.

## Updates after 0.6.0

When the app becomes active with online queries enabled, it checks the stable channel if 12 hours have elapsed since the last successful check. A failed check can retry on a later activation after 15 minutes. **Más → Actualizaciones** lets you check manually, disable automatic checks or copy the source URL.

Newer compatible builds are downloaded to the cache on unmetered Wi-Fi after automatic checks and verified against the feed. Turn this off under **Más → Actualizaciones**. Choose **Actualizar con BariStore** to check the package and continue. iSonexo opens the source in a-Shell mini or a-Shell. BariStore downloads its own copy and asks for confirmation. If neither app opens, choose **Guardar IPA** for manual installation. Renewing a signing profile leaves the installed version unchanged.

## Listen and explore

Import your audio with **Mi música → Importar desde Archivos**. Use `Artist - Title` filenames to identify local artists. Imported tracks support locked playback and system media controls. Apple previews are samples. YouTube requires consent and a visible player. Leaving the app stops video. YouTube Music prefers an Art Track where available.

On the song map, drag to rotate, pinch to zoom, drag with two fingers to pan and double-tap the background to reset. With a hardware keyboard, use Space, the side arrows, slash, Escape, Command-L and Command-M for playback, navigation, search, back, lyrics and the menu.

Tap **Más** (⋯) on the map.

| Control | What to try |
| --- | --- |
| Mi órbita | Drag to rotate, pinch to zoom and tap a planet to play. Use ⋯ to save a galaxy or open a shared link, import a .sonexo or JSON map, or export a .sonexo file. |
| Comparar | Inspect a recording, find its closest match or compare the eight factors against another song. |
| Enviar a TV | Enter the ten digits shown by the Sonexo receiver to send a track map and progress while the app remains active. Audio stays on the device. |
| Explorar | Browse artists, albums and genres, check the Top 50, search iTunes or import text, CSV, M3U and public YouTube lists. |
| Listas y cola | Build a playlist from saved songs or orbital connections and edit the queue. |
| Conexiones | Adjust the eight affinity weights, review scores, filter by language or artist and customize the map. |
| Reproducción | Choose a source, repeat a track, continue by affinity or use local audio. |
| Letras | Allow LRCLIB lookups for this session. Tap a timed line to seek when the recording matches. |
| Exportar | Share a PNG or silent six-second MP4, or present on an external display. |

### Más → Mi perfil

- **Vincular sonexo.app** requests read-only access. Compare the approval codes before signing in. Temporary access lasts up to 15 minutes. Remembering a device requires server support for rotating refresh tokens.
- **Biblioteca en GitHub** uses a separate sign-in. For an existing encrypted Desktop Gist, choose **Introducir código de vinculación** and enter the private library code from your other device. To create a backup, confirm **Combinar y guardar en GitHub**. Automatic sync merges additions and preserves remote items. Preferences transfer separately. Read [Privacy](PRIVACY.md) before choosing a backup destination.

- **Perfil portátil** exports an encrypted .sonexo-profile snapshot or merges compatible tracks, marks, lists and maps after a preview. It never edits the original. It does not keep a desktop vault mounted as the active profile.
- **Spotify Connect** controls an active, eligible Spotify player. Supply the public Client ID for a registered Web API app, with the exact redirect `isonexo-spotify://callback`. Playback controls require Premium. Playlist export sends known Spotify track IDs after explicit confirmation.
- **Cuenta de Google** is optional. The build reads the public iOS OAuth client from `GOOGLE_IOS_CLIENT_ID` and its registered bundle ID from `GOOGLE_IOS_BUNDLE_ID`. They must match the final signed app. Without a registered client, use the independent sonexo.app web flow. Do not add a client secret.

## Build and verify

Use stable Rust and Python 3 from the repository root. Packaging and simulator checks require macOS, Xcode 26 and iPhone and iPad simulator runtimes.

```sh
cargo test --manifest-path ios/Cargo.toml --release --locked
python3 ios/channel.py --self-test
bash ios/build.sh
bash ios/smoke.sh
```

The [workflow](../.github/workflows/ios.yml) uses the mobile version in `ios/Cargo.toml`. Publication to `ios-channel` requires both device-family jobs to pass on the official `ios-native` branch. Increment the release version for a new IPA.

Verify a signed upgrade on both physical devices. Check saved music, rotation, locked playback across tracks, Bluetooth, interruptions, account linking, backup recovery, external displays and the BariStore handoff.
