#!/usr/bin/env bash
# Invoked only by the release job after both simulator jobs have succeeded.
# The publishing branch has its own history. Never write the application tree.
set -euo pipefail
fail() { printf 'iSonexo channel: %s\n' "$*" >&2; exit 1; }
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REPOSITORY:-} == Ludwiing/sonexo-native &&
   ${GITHUB_REF:-} == refs/heads/ios-native && ${GITHUB_SHA:-} =~ ^[a-f0-9]{40}$ ]] ||
    fail 'Expected the official ios-native workflow'
[[ -n ${GITHUB_TOKEN:-} ]] || fail 'Missing Actions token'
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]] || fail 'Unexpected source checkout'
src="$(cd "$(dirname "$0")" && pwd)"
artifacts="$(cd "${1:?Supply the artifact directory}" && pwd)"
shopt -s nullglob
ipas=("$artifacts"/iSonexo-*.ipa)
[[ ${#ipas[@]} == 1 ]] || fail 'Expected exactly one device IPA'
ipa="${ipas[0]}"
name="$(basename "$ipa")"
[[ $name =~ ^iSonexo-([0-9]+\.[0-9]+\.[0-9]+)\.ipa$ ]] || fail 'Unexpected filename'
version="${BASH_REMATCH[1]}"
[[ -f "$ipa" && -f "$ipa.sha256" && ! -L "$ipa" && ! -L "$ipa.sha256" ]] ||
    fail 'Missing IPA or checksum'

# Only the GITHUB_TOKEN provided by Actions is used. Do not persist it in a
# remote, a file or an argument. Disable non-HTTPS Git transports and prompts.
export GIT_TERMINAL_PROMPT=0 GIT_ALLOW_PROTOCOL=https
channel="$(mktemp -d "${RUNNER_TEMP:-/tmp}/isonexo-channel.XXXXXXXX")"
trap 'rm -rf -- "$channel"' EXIT
git init --quiet --initial-branch=ios-channel "$channel"
cd "$channel"
git remote add origin https://github.com/Ludwiing/sonexo-native.git
remote_git() {
    git -c credential.helper= -c 'credential.helper=!f() { if test "$1" = get; then printf "username=x-access-token\npassword=%s\n" "$GITHUB_TOKEN"; fi; }; f' \
        -c http.followRedirects=false "$@"
}
still_current() {
    local current
    current="$(remote_git ls-remote --exit-code origin refs/heads/ios-native)"
    if [[ ${current%%$'\t'*} != "$GITHUB_SHA" ]]; then
        echo 'A newer source commit exists. Skipping publication.'
        exit 0
    fi
}
still_current
existing="$(remote_git ls-remote origin refs/heads/ios-channel)"
if [[ -n "$existing" ]]; then
    remote_git fetch --quiet --no-tags --depth=1 origin refs/heads/ios-channel
    # Read the previous index without checking out unknown files. Preserve
    # earlier versioned packages, and never replace an IPA on a rebuild.
    git update-ref refs/heads/ios-channel FETCH_HEAD
    git read-tree HEAD
    git show HEAD:apps.json > apps.json || fail 'Existing branch is not a channel'
    python3 -I - <<'PY'
import json
from pathlib import Path
feed = json.loads(Path('apps.json').read_text(encoding='utf-8'))
if (feed['sourceURL'] != 'https://raw.githubusercontent.com/Ludwiing/sonexo-native/ios-channel/apps.json'
        or feed['identifier'] != 'app.sonexo.ludwiing.isonexo.source'):
    raise SystemExit('Refusing to replace a different channel')
PY
    if git cat-file -e "HEAD:$name" 2>/dev/null; then
        echo "iSonexo $version was already published. Increment the version for a new IPA."
        exit 0
    fi
fi

env -u GITHUB_TOKEN python3 -I "$src/channel.py" --ipa "$ipa" --out "$channel"
git add -- apps.json icon.png "$name" "$name.sha256"
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit --quiet -m "iSonexo $version from $GITHUB_SHA [skip ci]"
still_current
# A race is rejected as a non-fast-forward. Never force a channel update.
remote_git push origin HEAD:refs/heads/ios-channel
printf 'Published iSonexo %s in ios-channel.\n' "$version"
