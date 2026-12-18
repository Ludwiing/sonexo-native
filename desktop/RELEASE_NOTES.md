## Sonexo Native 0.5.6

Windows and Linux x64 update from 0.4.x and 0.5.x with **⋯ → Updates**. Intel Macs are not supported: keep 0.4.12 on them.

### Mac without the Gatekeeper warning
- **Install from the Terminal** on a Mac with Apple silicon:
  ```bash
  curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash
  ```
  The script checks the ZIP against `SHA256SUMS.txt` and the app's code signature, replaces Sonexo.app in Applications and opens it. Files downloaded this way carry no quarantine mark, so macOS does not show *Apple could not verify "Sonexo"*.
- **Mac updates install themselves from now on.** Each release carries a separately signed `sonexo-update-macos.json`. From 0.5.6, **⋯ → Updates → Update and restart** checks it with the app's built-in key, downloads the ZIP, verifies its size, SHA-256, code signature, version and self-test, replaces Sonexo.app and restarts.
- **Updating from 0.5.5 or earlier** still needs the Terminal command, or **Download ZIP in browser** and replacing the whole Sonexo.app. `Sonexo-Native-0.5.6-macOS-Universal.zip` is the same Apple silicon build under the name 0.4.x looks for.

The macOS build uses an ad hoc signature without Apple notarization. A ZIP downloaded in a browser may be blocked until you allow it in System Settings.
