#!/bin/bash
# Runs only on the disposable Mac release runner. Never edit a local keychain.
set -euo pipefail
umask 077
[[ ${GITHUB_ACTIONS:-} = true && ${GITHUB_REF:-} = refs/heads/main && ${GITHUB_REPOSITORY:-} = promptadvisers/hover ]]
: "${MAC_P12_BASE64:?}" "${MAC_P12_PASSWORD:?}" "${APPLE_TEAM_ID:?}" "${ASC_KEY_BASE64:?}" "${ASC_KEY_ID:?}" "${ASC_ISSUER_ID:?}"
[[ $APPLE_TEAM_ID =~ ^[A-Z0-9]{10}$ ]]
# Keep signing secrets out of inherited environments.
export -n MAC_P12_BASE64 MAC_P12_PASSWORD ASC_KEY_BASE64
tmp=$(mktemp -d "$RUNNER_TEMP/hover.XXXXXXXX")
kc="$tmp/release.keychain-db"
cleanup() {
  security delete-keychain "$kc" >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
printf '%s' "$MAC_P12_BASE64" | base64 -D > "$tmp/developer.p12"
printf '%s' "$ASC_KEY_BASE64" | base64 -D > "$tmp/notary.p8"
pass=$(openssl rand -hex 32)
security create-keychain -p "$pass" "$kc"
security unlock-keychain -p "$pass" "$kc"
security set-keychain-settings -lut 7200 "$kc"
security import "$tmp/developer.p12" -f pkcs12 -k "$kc" -P "$MAC_P12_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$pass" "$kc" >/dev/null
unset MAC_P12_BASE64 MAC_P12_PASSWORD ASC_KEY_BASE64 pass
identity=$(security find-identity -v -p codesigning "$kc" | awk -v id="($APPLE_TEAM_ID)" '/"Developer ID Application: / && index($0,id) {print $2}')
[[ $identity =~ ^[0-9A-Fa-f]{40}$ ]]
ditto -x -k incoming/release/Hover-macOS.zip "$tmp"
app="$tmp/Hover.app"
codesign --verify --strict --deep "$app"
xcrun lipo "$app/Contents/MacOS/reflexdesk" -verify_arch x86_64 arm64
codesign --force --sign "$identity" --keychain "$kc" --timestamp --options runtime --entitlements scripts/release.entitlements "$app"
codesign --verify --strict --deep "$app"
codesign -dv --verbose=4 "$app" 2>&1 | grep -Fx "TeamIdentifier=$APPLE_TEAM_ID"
notarize() {
  xcrun notarytool submit "$1" --key "$tmp/notary.p8" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" --wait --timeout 45m
}
ditto -c -k --keepParent --norsrc "$app" "$tmp/app.zip"
notarize "$tmp/app.zip"
xcrun stapler staple "$app"
xcrun stapler validate "$app"
spctl --assess --type execute --verbose "$app"
mkdir -p release "$tmp/source"
ditto "$app" "$tmp/source/Hover.app"
ln -s /Applications "$tmp/source/Applications"
disk=release/Hover-macOS.dmg
hdiutil create -quiet -volname Hover -srcfolder "$tmp/source" -fs HFS+ -format UDZO "$disk"
codesign --sign "$identity" --keychain "$kc" --timestamp "$disk"
notarize "$disk"
xcrun stapler staple "$disk"
xcrun stapler validate "$disk"
codesign --verify --strict "$disk"
hdiutil verify -quiet "$disk"
spctl --assess --type open --context context:primary-signature --verbose "$disk"
(cd release && shasum -a 256 Hover-macOS.dmg > SHA256SUMS)
