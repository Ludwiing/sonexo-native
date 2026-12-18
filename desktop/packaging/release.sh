#!/usr/bin/env bash
# Called from desktop/ by the release workflow. Never move existing tags or
# replace uploaded bytes. Re-run just the failed publication job to resume.
set -euo pipefail
tag=$RELEASE_TAG
repo="repos/$GITHUB_REPOSITORY"
[[ "$tag" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
title="Sonexo Native $tag"
marker="$title ($GITHUB_SHA)"
stop() { echo "::error::$*" >&2; exit 1; }
check_release() {
  local releases
  releases=$(gh api --paginate "$repo/releases?per_page=100" | jq -sc 'add // []')
  draft=$(jq -er --arg tag "$tag" --arg marker "$marker" '
    [.[] | select(.tag_name == $tag)] |
    if length == 0 then "none"
    elif length == 1 and .[0].draft and .[0].name == $marker
        and .[0].author.login == "github-actions[bot]" then .[0].id
    else error("Release already exists or draft belongs to someone else") end' <<<"$releases")
  jq -e --arg tag "$tag" '
    def numbers: .[1:] | split(".") | map(tonumber);
    all(.[] | select(.draft == false and .prerelease == false) | .tag_name |
      select(test("^v[0-9]+[.][0-9]+[.][0-9]+$")); numbers < ($tag | numbers))
    ' <<<"$releases" >/dev/null || stop 'Use a newer version.'
}
check_tag() {
  target=$(gh api --paginate "$repo/tags?per_page=100" |
    jq -sr --arg tag "$tag" '[.[][] | select(.name == $tag)][0].commit.sha // "none"')
  [[ "$target" == none || "$target" == "$GITHUB_SHA" ]] || stop 'Tag points to another commit.'
  [[ "$target" != none || "$GITHUB_EVENT_NAME" == workflow_dispatch ]] || stop 'Pushed tag is missing.'
}
check_release
check_tag
[[ "$1" == check ]] && exit 0
[[ "$1" == publish ]]
cd dist
files=(Sonexo-channel.json sonexo-update.json sonexo-update-macos.json install-macos.sh
  Sonexo.exe sonexo-native SHA256SUMS.txt
  Sonexo-Native-"${tag#v}"-{Linux-x64.zip,Linux-x64.tar.gz,Windows-x64.zip,macOS-AppleSilicon.zip,macOS-Universal.zip})
sha256sum --check SHA256SUMS.txt
expected=$(sha256sum "${files[@]}" | jq -Rn '
  [inputs | split("  ") | {name:.[1], digest:("sha256:"+.[0]),state:"uploaded"}] | sort_by(.name)')
if [[ "$target" == none ]]; then
  gh api "$repo/git/refs" -f ref="refs/tags/$tag" -f sha="$GITHUB_SHA" >/dev/null
fi
# GitHub can accept a draft creation before the client sees a 5xx. Re-list
# before retrying. Only our bot's tagged draft for the exact SHA is eligible.
for delay in 0 5 15; do
  [[ "$draft" == none ]] || break
  sleep "$delay"
  check_release
  [[ "$draft" == none ]] || break
  if draft=$(gh api "$repo/releases" -f tag_name="$tag" -f name="$marker" -F draft=true --jq .id); then
    break
  fi
  check_release
done
[[ "$draft" =~ ^[0-9]+$ ]] || stop 'Draft unavailable. Re-run failed jobs to reuse the signed files.'
read_draft() {
  gh api "$repo/releases/$draft" | jq -ec --arg marker "$marker" --arg tag "$tag" '
    select(.draft and .name == $marker and .tag_name == $tag and .author.login == "github-actions[bot]") |
    [.assets[] | {name,digest,state}] | sort_by(.name)'
}
uploaded=$(read_draft)
jq -e --argjson expected "$expected" '. - $expected == []' <<<"$uploaded" >/dev/null ||
  stop 'Draft contains unrecognized or incomplete assets. Inspect it manually.'
missing=()
for file in "${files[@]}"; do
  if ! jq -e --arg f "$file" 'any(.[]; .name == $f)' <<<"$uploaded" >/dev/null; then missing+=("$file"); fi
done
if (( ${#missing[@]} )); then
  gh release upload "$tag" --repo "$GITHUB_REPOSITORY" "${missing[@]}"
fi
check_release
check_tag
[[ "$target" == "$GITHUB_SHA" ]] || stop 'Tag changed.'
[[ "$draft" =~ ^[0-9]+$ ]] || stop 'Draft changed.'
jq -e --argjson expected "$expected" '. == $expected' <<<"$(read_draft)" >/dev/null ||
  stop 'Upload verification failed.'
# GitHub release notes are written in English in desktop/RELEASE_NOTES.md.
# RELEASE_NOTES.txt holds the localized notes inside the signed manifest.
if [[ -s ../RELEASE_NOTES.md ]]; then
  notes=$(head -c 20000 ../RELEASE_NOTES.md)
else
  notes="Windows and Linux x64 with built-in updates. macOS for Apple silicon requires manual installation."
fi
gh api -X PATCH "$repo/releases/$draft" -F draft=false -f make_latest=true \
  -f name="$title" -f body="$notes" --jq .html_url
