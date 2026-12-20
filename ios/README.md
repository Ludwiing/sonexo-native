# iSonexo · iPhone and iPad

iSonexo is the native iOS 16+ edition of Sonexo. Rust calls UIKit, Core Graphics, AVFoundation and MediaPlayer directly. Only the optional official YouTube player uses WebKit. The interface is in Spanish.

## Install on your device

1. Download the **iSonexo** artifact from a successful [mobile workflow run](https://github.com/Ludwiing/sonexo-native/actions/workflows/ios.yml?query=branch%3Aios-native). Extract the zip and keep the IPA, SHA-256 sidecar and installer together.
2. Install [xtool](https://github.com/xtool-org/xtool/releases) 1.25.1 or newer on a supported Mac or Linux computer. On Linux make sure usbmuxd is running. Connect one unlocked device by USB and trust the computer.
3. In the extracted directory run `bash install.sh --login` for the first installation or `bash install.sh` for subsequent builds. The script checks the IPA hash, checks for a USB device and uses xtool to sign and install. If prompted, enable Developer Mode and trust your developer profile on your device. Repeat for your other device. Apple credentials stay in your local xtool session. Never send them to the project.

On Linux, an alternative is to save the matching IPA and `Instalar-iSonexo-Linux.sh` in one directory and run `bash Instalar-iSonexo-Linux.sh`. This checks the embedded IPA hash and uses xtool from PATH, or downloads the pinned official AppImage to a temporary directory and verifies it. Use `--sesion-activa` to keep an existing login.

For a standalone IPA, run these commands from its directory. Skip login if already signed in. Substitute the filename of the build you downloaded.

```sh
xtool auth login
xtool devices --usb --no-wait
xtool install --usb ./iSonexo-0.5.16.ipa
```

The CI package has an ad hoc signature for structural verification. It needs Apple provisioning and a new signature for physical installation. It is not a TestFlight or App Store distribution. A development profile may need periodic renewal. Keep backups and use the same signing account for updates.

## Listening

- Tap the folder, then **Importar desde Archivos**. Import local MP3, M4A, WAV, AAC, FLAC, AIFF or CAF recordings that the device can decode. The app copies them to its Music folder. File names of the form `Artist - Title` also provide the artist. Select a track to play, lock the device and use the system player to pause, resume, seek or skip. The local queue stays local.
- Search by song, artist or album. Select a planet to play its available Apple preview. Select **Afinidad** to change the recommendation preset. Tap the heart to save an item. A catalog entry is metadata and does not include a full recording.
- The video button opens the official YouTube player after consent, where available. YouTube needs an active, visible player. Closing it or leaving the app stops its playback. YouTube Premium and private Sonexo or GitHub accounts are not linked in this build. See [Privacy](PRIVACY.md).

## Shared development

The mobile crate compiles the same Rust affinity engine, search, track model, catalog and cover references as the desktop app. It reads validated video selections and newer stream reports from the web sources in this repository at build time. It never executes web code for the song map. The installer package version follows `desktop/Cargo.toml`.

Every push to `ios-native` runs the mobile workflow. It will also run on `main` once merged there. Changes on a different branch or a separate upstream repository only become available after integration. New platform interfaces, login methods and provider-specific APIs still need native implementation and testing. Workflow artifacts do not modify installed apps. Install each new IPA with xtool.

## Build and check

Run the following from the repository root with Rust stable. Device and simulator packaging require macOS with Xcode 26 and an iOS simulator runtime for both device families.

```sh
cargo test --manifest-path ios/Cargo.toml --release --locked
bash ios/build.sh
bash ios/smoke.sh
```

The build checks the device architecture, Mach-O platform, bundle and signature after extracting the IPA. It leaves the files under `ios/out/`. The smoke test creates disposable simulators, generates two local WAV files in the simulator only and switches to Settings and requires both AVPlayer end notifications while iSonexo is in the background. It checks that the original process returns to the foreground. It also captures the running app. No user audio, Apple account or signing key is needed for CI.

Before distributing a build test with an actual locked iPhone and iPad. Start two imported tracks, lock for longer than a track, confirm that the second plays, then test play/pause, seek, next, previous, headphone removal and a phone interruption. Reopen the app and verify saved tracks. Simulator checks do not validate physical lock-screen or Bluetooth behavior.
