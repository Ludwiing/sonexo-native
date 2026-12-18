#!/bin/bash
# Package an ad hoc signed Sonexo.app for Apple silicon (arm64 only).
# Intel Macs are not supported. Supports Apple's Bash 3.2.
set -euo pipefail
if [[ "$(uname -s)" != Darwin ]]; then
    echo "This package requires macOS and the Xcode command line tools." >&2
    exit 1
fi

cd "$(dirname "$0")/../.."
config="$PWD/packaging/macos"
MACOSX_DEPLOYMENT_TARGET="$(plutil -extract LSMinimumSystemVersion raw -o - "$config/Info.plist")"
export MACOSX_DEPLOYMENT_TARGET
export CARGO_TARGET_DIR="$PWD/target"
output="$CARGO_TARGET_DIR/macos"
mkdir -p "$output"
stage="$(mktemp -d "$output/build.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT

rustup toolchain install stable --profile minimal --no-self-update
rustup target add --toolchain stable aarch64-apple-darwin
# Cargo emits either #sonexo-native@X.Y.Z or #X.Y.Z for a path package.
package_id="$(cargo +stable pkgid --locked -p sonexo-native)"
version="${package_id##*#}"
version="${version##*@}"
if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Expected a stable package version, got $version" >&2
    exit 1
fi

cargo +stable build --locked --release --bin sonexo-native --target aarch64-apple-darwin

# The WKWebView bridge tests run natively on the build host, which can be an
# Intel runner when GitHub has no Apple silicon capacity. The shipped binary
# is always arm64 only.
host="$(uname -m)"
cargo +stable test --locked --release --bin sonexo-native youtube::macos::tests
app="$stage/Sonexo.app"
resources="$app/Contents/Resources"
binary="$app/Contents/MacOS/sonexo-native"
plist="$app/Contents/Info.plist"
icons="$stage/Sonexo.iconset"
mkdir -p "$app/Contents/MacOS" "$resources" "$icons"
cp "$config/Info.plist" "$plist"
plutil -replace CFBundleShortVersionString -string "$version" "$plist"
plutil -replace CFBundleVersion -string "$version" "$plist"
plutil -lint "$plist"

# Produce all Finder and Dock icon sizes using the upstream Sonexo artwork.
for size in 16 32 128 256 512; do
    for scale in 1 2; do
        pixels=$((size * scale))
        suffix=""
        if [[ $scale == 2 ]]; then suffix="@2x"; fi
        sips -z "$pixels" "$pixels" "$config/sonexo-512.png" \
            --out "$icons/icon_${size}x${size}${suffix}.png" >/dev/null
    done
done
iconutil -c icns "$icons" -o "$resources/Sonexo.icns"
cp LICENSE THIRD_PARTY.txt assets/*-LICENSE.txt assets/SOURCES.md "$resources/"

cp "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/sonexo-native" "$binary"
chmod 755 "$binary"
xcrun lipo "$binary" -verify_arch arm64
if xcrun lipo "$binary" -verify_arch x86_64 2>/dev/null; then
    echo "Unexpected Intel slice" >&2
    exit 1
fi
xcrun lipo -archs "$binary"
codesign --force --sign - --timestamp=none "$app"

# Verify the archived bundle so a lost executable bit also fails CI.
archive="Sonexo-Native-$version-macOS-AppleSilicon.zip"
ditto -c -k --keepParent "$app" "$stage/$archive"
ditto -x -k "$stage/$archive" "$stage/check"
checked="$stage/check/Sonexo.app"
codesign --verify --strict --verbose=2 "$checked"
if [[ "$host" == arm64 ]]; then
    "$checked/Contents/MacOS/sonexo-native" --self-test "--expect-version=$version"
else
    # An Intel host cannot execute the arm64 app. The architecture and
    # signature checks above still apply to the archived bundle.
    echo "Skipping the arm64 self-test on $host"
fi
mv -f "$stage/$archive" "$output/$archive"
(cd "$output" && shasum -a 256 "$archive" > "$archive.sha256" && shasum -a 256 -c "$archive.sha256")
printf 'Created %s\n' "$output/$archive"
