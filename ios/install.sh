#!/bin/bash
# Run locally after extracting the iSonexo artifact. xtool owns the Apple login.
set -euo pipefail

fail() { echo "iSonexo: $*" >&2; exit 1; }
usage="Usage: bash install.sh [--login] [path/to/iSonexo-version.ipa]"
login=false
case "${1:-}" in
    --login) login=true; shift ;;
    --help|-h) echo "$usage"; exit 0 ;;
esac
[[ $# -le 1 ]] || fail "$usage"
case "$(uname -s)" in
    Darwin|Linux) ;;
    *) fail "Run on Linux or macOS." ;;
esac

if [[ $# == 1 ]]; then
    ipa="$1"
else
    script_dir="$(cd "$(dirname "$0")" && pwd)"
    shopt -s nullglob
    archives=("$script_dir"/iSonexo-*.ipa "$script_dir"/out/iSonexo-*.ipa)
    [[ ${#archives[@]} == 1 ]] || fail "Specify one IPA. $usage"
    ipa="${archives[0]}"
fi
[[ -f "$ipa" && -f "$ipa.sha256" ]] || fail "Keep the IPA and its .sha256 file together."
# Hash the requested IPA only, even if the sidecar lists a different filename.
expected="$(awk 'NR == 1 {print $1}' < "$ipa.sha256")"
if command -v sha256sum >/dev/null; then
    actual="$(sha256sum < "$ipa")"
else
    actual="$(shasum -a 256 < "$ipa")"
fi
[[ "${actual%% *}" == "$expected" ]] || fail "IPA checksum mismatch. Download the artifact again."

release="https://github.com/xtool-org/xtool/releases/tag/1.25.1"
command -v xtool >/dev/null || fail "Install xtool 1.25.1 or later from $release."
version="$(xtool --version)"
[[ "$version" =~ ([0-9]+)\.([0-9]+)\.([0-9]+) ]] || fail "Unknown xtool version: $version"
(( BASH_REMATCH[1] > 1 || (BASH_REMATCH[1] == 1 && (BASH_REMATCH[2] > 25 ||
    (BASH_REMATCH[2] == 25 && BASH_REMATCH[3] >= 1))) )) || fail "Update xtool to 1.25.1 or later."

devices="$(xtool devices --usb --no-wait)"
[[ -n "$devices" ]] || fail "Connect and unlock your iPhone or iPad, then trust this computer."
if [[ "$login" == true ]]; then
    xtool auth login
fi
xtool install --usb "$ipa"
