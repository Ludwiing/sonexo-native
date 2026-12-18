#!/bin/bash
# Install or update Sonexo Native on a Mac with Apple silicon:
#
#   curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash
#
# Files downloaded with curl carry no quarantine mark, so macOS opens the app
# without the "Apple could not verify" warning. The ZIP is checked against
# SHA256SUMS.txt from the same release and its code signature is verified
# before the old Sonexo.app is replaced. Supports Apple's Bash 3.2.
set -euo pipefail

main() {
    local repo="Ludwiing/sonexo-native"
    fail() { echo "Sonexo: $*" >&2; exit 1; }
    [[ "$(uname -s)" == Darwin ]] || fail "este instalador es para macOS."
    [[ "$(uname -m)" == arm64 ]] || fail "Sonexo Native para Mac necesita Apple silicon (M1 o posterior)."

    # The latest stable release, from GitHub's redirect to its tag page.
    # tmp stays global: the EXIT trap runs after main returns.
    local latest tag version zip base expected actual app dest
    latest="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest")"
    tag="${latest##*/}"
    [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "no se encontró la última versión."
    version="${tag#v}"
    zip="Sonexo-Native-$version-macOS-AppleSilicon.zip"
    base="https://github.com/$repo/releases/download/$tag"

    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    echo "Descargando Sonexo $version…"
    curl -fL --progress-bar -o "$tmp/$zip" "$base/$zip"
    curl -fsSL -o "$tmp/SHA256SUMS.txt" "$base/SHA256SUMS.txt"
    expected="$(awk -v f="$zip" '$2 == f { print $1 }' "$tmp/SHA256SUMS.txt")"
    actual="$(shasum -a 256 "$tmp/$zip" | awk '{ print $1 }')"
    [[ -n "$expected" && "$expected" == "$actual" ]] || fail "el ZIP no coincide con SHA256SUMS.txt. No se instaló nada."

    ditto -x -k --noqtn "$tmp/$zip" "$tmp/new"
    app="$tmp/new/Sonexo.app"
    [[ -d "$app" && ! -L "$app" ]] || fail "el ZIP no contiene Sonexo.app."
    codesign --verify --strict "$app" || fail "la firma de Sonexo.app no es válida. No se instaló nada."

    dest="/Applications"
    if [[ ! -w "$dest" ]]; then
        dest="$HOME/Applications"
        mkdir -p "$dest"
    fi
    if pgrep -x sonexo-native >/dev/null 2>&1; then
        echo "Cerrando Sonexo…"
        osascript -e 'tell application id "io.github.ludwiing.sonexo-native" to quit' >/dev/null 2>&1 || true
        local wait=0
        while pgrep -x sonexo-native >/dev/null 2>&1; do
            wait=$((wait + 1))
            [[ $wait -le 30 ]] || fail "cierra Sonexo y vuelve a ejecutar el instalador."
            sleep 1
        done
    fi
    if [[ -e "$dest/Sonexo.app" ]]; then
        mv "$dest/Sonexo.app" "$tmp/old.app"
    fi
    if ! ditto "$app" "$dest/Sonexo.app"; then
        rm -rf "$dest/Sonexo.app"
        if [[ -e "$tmp/old.app" ]]; then mv "$tmp/old.app" "$dest/Sonexo.app"; fi
        fail "no se pudo copiar Sonexo.app en $dest. Se conserva la versión anterior."
    fi
    xattr -dr com.apple.quarantine "$dest/Sonexo.app" 2>/dev/null || true
    echo "Sonexo $version está instalada en $dest/Sonexo.app. Tu biblioteca se conserva."
    open "$dest/Sonexo.app"
}

# Run only after the whole script has arrived through the pipe.
main "$@"
