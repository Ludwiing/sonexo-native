# Sonexo Native for macOS

Use a Mac with the macOS SDK, Xcode command line tools and [rustup](https://rustup.rs/). A GitHub Actions `macos-15-intel` runner cross-compiles the arm64 app, because Apple silicon runners are often unavailable. On an Intel host the script skips the arm64 self-test and still checks the architecture and signature. From the Rust project directory, run

```sh
bash packaging/macos/build.sh
```

The script installs the stable `aarch64-apple-darwin` target and builds the locked project for Apple silicon only. Intel Macs are not supported from 0.5.0. The minimum deployment target is macOS 12. The ZIP in `target/macos/` contains **Sonexo.app**. An adjacent `.sha256` file records the ZIP checksum. The script checks both architectures and the code signature, then runs the extracted app's self-test on the host architecture.

Select **Play in Sonexo → YouTube** or **YouTube Music** for the official player in a visible WKWebView. **Open in another app** offers external YouTube and YouTube Music playback using the browser session. A Google account linked to the local profile does not transfer a browser's Premium session. To include a public desktop OAuth client ID, set `SONEXO_GOOGLE_DESKTOP_CLIENT_ID` before running the build script. Never package a client secret or OAuth file.

In **⋯ → Updates → Check for updates**, Sonexo checks GitHub Releases for a newer stable Apple silicon ZIP (or the Universal ZIP of releases before 0.5.0). Click **Download ZIP in browser**, unzip the package, quit Sonexo and replace the entire **Sonexo.app** in Applications. The library lives separately. The Windows and Linux executable updater does not replace macOS bundles.

This build uses an ad hoc signature. Public distribution outside the Mac App Store normally requires a separate [Developer ID signing and notarization process](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution). An ad hoc build downloaded in a browser is blocked by Gatekeeper. Install it with `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash` ([install.sh](install.sh)), which downloads without a quarantine mark and checks the ZIP and its signature. From 0.5.6 the app installs later versions itself from a signed macOS manifest.

The source icon is an unchanged copy of [Sonexo's 512 px artwork](https://github.com/sr3m/sonexo/blob/79cf649e6f75d7cfb304c28fc9ae2dffba1e11f9/src/assets/sonexo-512.png) under the [MIT license](../../LICENSE).
