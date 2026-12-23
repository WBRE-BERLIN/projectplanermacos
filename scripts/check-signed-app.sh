#!/usr/bin/env bash
# Stops a release whose app macOS would refuse: scripts/check-signed-app.sh path/to/ProjectPlaner.app <team id>
set -euo pipefail

APP="${1:?path of the app missing}"
TEAM="${2:?team id missing}"

codesign --verify --deep --strict --verbose=1 "$APP"
bad=0
while IFS= read -r file; do
  [[ "$(file -b "$file")" == *Mach-O* ]] || continue
  info="$(codesign --display --verbose=2 "$file" 2>&1 || true)"
  if ! grep -q "TeamIdentifier=$TEAM" <<< "$info" || ! grep -q "flags=.*runtime" <<< "$info"; then
    echo "::error::Not signed for notarization: ${file#"$APP"/}"
    bad=1
  fi
done < <(find "$APP" -type f)
[[ $bad == 0 ]] || exit 1
xcrun stapler validate "$APP"
# the same question macOS asks when the app is opened for the first time
verdict="$(spctl --assess --type execute --verbose=2 "$APP" 2>&1)" || { echo "$verdict"; exit 1; }
grep -q "Notarized Developer ID" <<< "$verdict" || { echo "::error::Signed, but not notarized: $verdict"; exit 1; }
echo "Signed and notarized: $(basename "$APP")"
