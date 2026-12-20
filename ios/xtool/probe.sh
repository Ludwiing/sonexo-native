#!/bin/bash
# Run only on a fresh GitHub-hosted Mac. Never sign or upload personal data here.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${RUNNER_OS:-}" == macOS ]] || exit 2
[[ "$(xtool --version)" == *1.25.1* ]]
work=$(mktemp -d "$RUNNER_TEMP/isonexo.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
# Reuse the Cargo build, bundle metadata and artwork from this exact checkout.
ditto -x -k out/iSonexo-*.ipa "$work/original"
reference="$work/original/Payload/iSonexo.app"
cp target/aarch64-apple-ios/release/libisonexo_full.a "$work/libsonexo_ios.a"
cp xtool/Package.swift "$reference/Info.plist" "$reference/"*.png "$reference/LICENSE.txt" "$work/"
cd "$work"
mkdir -p Sources/RustEntry/include
# SwiftPM requires a source file. This empty translation unit contains no app code.
touch Sources/RustEntry/empty.c
plutil -create xml1 Empty.entitlements
{
    echo 'version: 1'
    echo 'product: iSonexo'
    echo "bundleID: $(plutil -extract CFBundleIdentifier raw -o - Info.plist)"
    echo 'infoPath: Info.plist'
    echo 'skipLSP: true'
    echo 'entitlementsPath: Empty.entitlements'
    echo 'resources:'
    for file in *.png LICENSE.txt; do echo "  - $file"; done
} > xtool.yml

# Request the Apple signature separately. No credentials, prompts or secrets in CI.
# Check the specific diagnostic so network, packaging and other errors cannot pass.
if xtool dev build -c release --sign --ipa </dev/null >"$work/authorization.log" 2>&1; then
    echo "::error::Unexpected signing identity on a clean runner. No output retained."
    exit 1
fi
if ! grep -Fq 'requires logging in with' "$work/authorization.log" ||
   ! grep -Fq 'xtool auth' "$work/authorization.log"; then
    echo "::error::Unrecognized xtool signing error. No account output retained."
    exit 1
fi
echo "::warning::Apple signing BLOCKED. xtool requires login. No device profile issued."
echo '### iSonexo · xtool signing check' >> "$GITHUB_STEP_SUMMARY"
echo '* Apple development signing **blocked**. No Apple session or device provisioning on this runner.' >> "$GITHUB_STEP_SUMMARY"

# Positive control: make xtool link the real Rust app and sign for integrity only.
xtool dev build -c release --ipa </dev/null
ditto -x -k xtool/iSonexo.ipa "$work/check"
app="$work/check/Payload/iSonexo.app"
test ! -e "$app/embedded.mobileprovision"
test -x "$app/iSonexo"
codesign --verify --strict --verbose=2 "$app"
codesign -dv --verbose=2 "$app" 2>&1 | grep -i 'Signature=adhoc'
test "$(xcrun lipo -archs "$app/iSonexo")" = arm64
xcrun vtool -show-build "$app/iSonexo" | grep -Ei 'platform[[:space:]]+IOS[[:space:]]*$'
python3 - "$reference" "$app" <<'PY'
from pathlib import Path
import plistlib, sys
ref, check = map(Path, sys.argv[1:])
a, b = (plistlib.loads((p / 'Info.plist').read_bytes()) for p in (ref, check))
for key in ('CFBundleIdentifier', 'CFBundleExecutable', 'CFBundleVersion',
            'CFBundleShortVersionString', 'MinimumOSVersion', 'UIDeviceFamily',
            'CFBundleSupportedPlatforms', 'UIBackgroundModes', 'CFBundleIcons', 'CFBundleIcons~ipad'):
    if a[key] != b[key]:
        raise SystemExit(f'Different {key}')
for f in [*ref.glob('*.png'), ref / 'LICENSE.txt']:
    if f.read_bytes() != (check / f.name).read_bytes():
        raise SystemExit(f'Different {f.name}')
print("Rust iSonexo", b['CFBundleShortVersionString'], "arm64, iPhone + iPad, audio mode and assets checked.")
PY
echo '* Rust app packaging and local signature **verified**. Same resources, version, device families and background audio declaration as the native build.' >> "$GITHUB_STEP_SUMMARY"
echo '* No installable Apple-signed IPA was generated. The temporary package is discarded.' >> "$GITHUB_STEP_SUMMARY"
