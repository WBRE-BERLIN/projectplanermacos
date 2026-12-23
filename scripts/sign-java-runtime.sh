#!/usr/bin/env bash
# Signs every program and library of the packed Java runtimes, which Apple requires for notarization.
# Tauri signs the app itself, but not programs that lie among its resources.
#
#   scripts/sign-java-runtime.sh "Developer ID Application: ..."
#   scripts/sign-java-runtime.sh -        without a certificate, to test the same restrictions
#
# Run it after build-mpp-converter.sh and before the app is built.
set -euo pipefail

cd "$(dirname "$0")/.."
IDENTITY="${1:?signing identity missing}"
ENTITLEMENTS=src-tauri/java.entitlements.plist
options=(--force --options runtime --sign "$IDENTITY")
[[ "$IDENTITY" == "-" ]] || options+=(--timestamp)

count=0
sign() {
  chmod u+w "$1"
  codesign "${options[@]}" "${@:2}" "$1"
  codesign --verify --strict "$1"
  count=$((count + 1))
}

for jre in src-tauri/resources/mpp/jre-*; do
  [[ -d "$jre" ]] || { echo "No Java runtime found; run scripts/build-mpp-converter.sh first." >&2; exit 1; }
  while IFS= read -r file; do
    case "$(file -b "$file")" in
      *Mach-O*executable*) sign "$file" --entitlements "$ENTITLEMENTS" ;;
      *Mach-O*) sign "$file" ;;
    esac
  done < <(find "$jre" -type f)
done
[[ $count -gt 0 ]] || { echo "Nothing to sign was found." >&2; exit 1; }
echo "Signed $count files of the Java runtimes"
