#!/bin/bash
# Default: package a device IPA for local re-signing. Pass "simulator" for smoke.sh.
set -euo pipefail
cd "$(dirname "$0")"

fail() { echo "iSonexo: $*" >&2; exit 1; }
[[ "$(uname -s)" == Darwin ]] || fail "Building requires macOS and Xcode."
mode="${1:-device}"
case "$mode" in
    device)
        sdk=iphoneos
        platform=iPhoneOS
        macho_platform=IOS
        arch=arm64
        rust_target=aarch64-apple-ios
        suffix=""
        ;;
    simulator)
        sdk=iphonesimulator
        platform=iPhoneSimulator
        macho_platform=IOSSIMULATOR
        arch="$(uname -m)"
        case "$arch" in
            arm64) rust_target=aarch64-apple-ios-sim ;;
            x86_64) rust_target=x86_64-apple-ios ;;
            *) fail "Unsupported simulator architecture: $arch" ;;
        esac
        suffix=-simulator
        ;;
    *) fail "Usage: bash build.sh [device|simulator]" ;;
esac

export CARGO_TARGET_DIR="$PWD/target"
output="$PWD/out"
mkdir -p "$output"
stage="$(mktemp -d "$output/build.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT

# AppDelegate currently owns the window. SDK 27 requires scene-based lifecycle.
sdk_version="$(xcrun --sdk "$sdk" --show-sdk-version)"
[[ "${sdk_version%%.*}" -lt 27 ]] || fail "Select Xcode 26 via DEVELOPER_DIR."
sdk_root="$(xcrun --sdk "$sdk" --show-sdk-path)"
IPHONEOS_DEPLOYMENT_TARGET="$(plutil -extract MinimumOSVersion raw -o - Info.plist)"
export IPHONEOS_DEPLOYMENT_TARGET
target="${arch}-apple-ios${IPHONEOS_DEPLOYMENT_TARGET}${suffix}"

# Version the mobile app independently. Keep the bundle identifier stable.
version="$(cargo +stable metadata --manifest-path Cargo.toml --locked \
    --no-deps --format-version 1 | python3 -c '
import json, sys
print(next(p["version"] for p in json.load(sys.stdin)["packages"] if p["name"] == "sonexo-ios"))
')"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Invalid version: $version"
printf 'Building iSonexo %s for %s (SDK %s)\n' "$version" "$target" "$sdk_version"
rustup target add --toolchain stable "$rust_target"
cargo +stable build --locked --release --lib --target "$rust_target"

app="$stage/Payload/iSonexo.app"
plist="$app/Info.plist"
mkdir -p "$app"
cp Info.plist "$plist"
plutil -replace CFBundleShortVersionString -string "$version" "$plist"
plutil -replace CFBundleSupportedPlatforms -json "[\"$platform\"]" "$plist"
plutil -replace DTPlatformName -string "$sdk" "$plist"
# Optional iOS OAuth client only. No desktop secrets belong in the app.
python3 - "$plist" <<'PYGOOGLE'
import os,sys,plistlib,re
from pathlib import Path
client=os.environ.get("GOOGLE_IOS_CLIENT_ID","").strip()
if client:
    assert re.fullmatch(r"[0-9]+-[A-Za-z0-9_-]+[.]apps[.]googleusercontent[.]com",client), "Invalid public iOS OAuth client"
    path=Path(sys.argv[1])
    info=plistlib.loads(path.read_bytes())
    info["GIDClientID"]=client
    info["SXGoogleBundleID"]=os.environ.get("GOOGLE_IOS_BUNDLE_ID","").strip() or info["CFBundleIdentifier"]
    info.setdefault("CFBundleURLTypes",[]).append({"CFBundleTypeRole":"Editor","CFBundleURLSchemes":[".".join(reversed(client.split(".")))]})
    path.write_bytes(plistlib.dumps(info))
PYGOOGLE
plutil -lint "$plist"

# Reuse the same objects for the standalone IPA and optional xtool diagnostic.
objs=()
for file in native/*.m; do
    obj="$stage/$(basename "$file").o"
    xcrun --sdk "$sdk" clang -target "$target" -isysroot "$sdk_root" -O2 -fblocks -fobjc-arc -fmodules -c "$file" -o "$obj"
    objs+=("$obj")
done
for file in native/*.swift; do
    module="$(basename "$file" .swift)"
    xcrun --sdk "$sdk" swiftc -swift-version 5 -parse-as-library -O -target "$target" -sdk "$sdk_root" -module-name "$module" -emit-object "$file" -o "$stage/$module.o"
    objs+=("$stage/$module.o")
done
rustlib="$CARGO_TARGET_DIR/$rust_target/release/libsonexo_ios.a"
archive_path="$CARGO_TARGET_DIR/$rust_target/release/libisonexo_full.a"
xcrun libtool -static -o "$archive_path" "$rustlib" "${objs[@]}"
xcrun --sdk "$sdk" swiftc -target "$target" -sdk "$sdk_root" -O -o "$app/iSonexo" -Xlinker -u -Xlinker _main -Xlinker -dead_strip -Xlinker -rpath -Xlinker /usr/lib/swift "$archive_path" -framework UIKit -framework Foundation -framework AVFoundation -framework AVFAudio -framework MediaPlayer -framework CoreMedia -framework AudioToolbox -framework CoreGraphics -framework CoreFoundation -framework QuartzCore -framework WebKit -framework Security -framework SafariServices -framework CryptoKit -framework CoreVideo -framework ImageIO -framework UniformTypeIdentifiers -framework AuthenticationServices -framework CoreImage -framework Network -lobjc -lc++ -liconv -lz

cp ../desktop/assets/sonexo-header-neon.png "$app/logo.png"
cp ../LICENSE "$app/LICENSE.txt"
make_icon() {
    sips -z "$1" "$1" ../desktop/packaging/macos/sonexo-512.png \
        --out "$app/AppIcon$2.png" >/dev/null
}
make_icon 120 60x60@2x
make_icon 180 60x60@3x
make_icon 76 76x76
make_icon 152 76x76@2x
make_icon 167 83.5x83.5@2x
codesign --force --sign - --timestamp=none "$app"

verify_bundle() {
    local bundle="$1"
    local executable="$1/iSonexo"
    [[ -x "$executable" ]] || fail "Missing executable"
    plutil -lint "$bundle/Info.plist"
    [[ "$(plutil -extract CFBundleSupportedPlatforms.0 raw -o - "$bundle/Info.plist")" == "$platform" ]] \
        || fail "Unexpected bundle platform"
    python3 -c 'import sys,plistlib
if plistlib.load(open(sys.argv[1], "rb"))["CFBundleSupportedPlatforms"] != [sys.argv[2]]:
    raise SystemExit("Expected one runtime platform")' "$bundle/Info.plist" "$platform"
    [[ "$(xcrun lipo -archs "$executable")" == "$arch" ]] || fail "Unexpected CPU architecture"
    # Device and simulator binaries can both be arm64. Check the Mach-O platform too.
    xcrun vtool -show-build "$executable" | grep -Ei "platform[[:space:]]+${macho_platform}[[:space:]]*$" \
        || fail "Unexpected Mach-O platform"
    codesign --verify --strict --verbose=2 "$bundle"
}

if [[ "$mode" == simulator ]]; then
    verify_bundle "$app"
    mkdir -p "$output/simulator"
    rm -rf "$output/simulator/iSonexo.app"
    mv "$app" "$output/simulator/"
    exit 0
fi

archive="iSonexo-$version.ipa"
ditto -c -k --norsrc --keepParent "$stage/Payload" "$stage/$archive"
ditto -x -k "$stage/$archive" "$stage/check"
verify_bundle "$stage/check/Payload/iSonexo.app"
mv -f "$stage/$archive" "$output/"
cp install.sh "$output/"
(cd "$output" && shasum -a 256 "$archive" > "$archive.sha256" && shasum -a 256 -c "$archive.sha256")
printf 'Created %s\n' "$output/$archive"
digest="$(awk 'NR==1 {print $1}' "$output/$archive.sha256")"
sed -e "s/@IPA@/$archive/g" -e "s/@IPA_HASH@/$digest/g" instalar-linux.sh.in > "$output/Instalar-iSonexo-Linux.sh"
bash -n "$output/Instalar-iSonexo-Linux.sh"
