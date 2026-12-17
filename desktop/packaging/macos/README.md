# Sonexo Native for macOS

Use a Mac with the macOS SDK, Xcode command line tools and [rustup](https://rustup.rs/). A GitHub Actions `macos-15-intel` runner provides the build environment. From the Rust project directory, run

```sh
bash packaging/macos/build.sh
```

The script installs the two stable Rust targets, builds the locked project for Apple silicon and Intel, and combines both slices with `lipo`. The minimum deployment target is macOS 12. The ZIP in `target/macos/` contains **Sonexo.app**. An adjacent `.sha256` file records the ZIP checksum. The script checks both architectures and the code signature, then runs the extracted app's self-test on the host architecture.

This development build uses an ad hoc signature. Public distribution outside the Mac App Store requires a separate [Developer ID signing and notarization process](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution). An ad hoc build downloaded from the internet may be blocked by Gatekeeper.

The source icon is an unchanged copy of [Sonexo's 512 px artwork](https://github.com/sr3m/sonexo/blob/79cf649e6f75d7cfb304c28fc9ae2dffba1e11f9/src/assets/sonexo-512.png) under the [MIT license](../../LICENSE).
