#!/bin/bash
set -euo pipefail
umask 077
: "${IOS_P12_BASE64:?Mangler IOS_P12_BASE64}"
: "${IOS_P12_PASSWORD:?Mangler IOS_P12_PASSWORD}"
: "${IOS_PROFILE_BASE64:?Mangler IOS_PROFILE_BASE64}"
work=$(mktemp -d "$RUNNER_TEMP/lyt.XXXXXX")
chain="$work/signing.keychain-db"
profile=""
live_profile=""
cleanup() {
  if [[ -n "$profile" ]]; then rm -f "$profile"; fi
  if [[ -n "$live_profile" ]]; then rm -f "$live_profile"; fi
  security delete-keychain "$chain" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
printf '%s' "$IOS_PROFILE_BASE64" | base64 -D > "$work/profile.mobileprovision"
printf '%s' "$IOS_P12_BASE64" | base64 -D > "$work/dist.p12"
unset IOS_P12_BASE64 IOS_PROFILE_BASE64
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$chain"
security set-keychain-settings -lut 7200 "$chain"
security unlock-keychain -p "$password" "$chain"
# A temporary keychain may lack Apple's intermediate for distribution identities.
curl -fsSL --retry 3 https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer -o "$work/G3.cer"
echo "dcf21878c77f4198e4b4614f03d696d89c66c66008d4244e1b99161aac91601f  $work/G3.cer" | shasum -a 256 -c -
security import "$work/G3.cer" -k "$chain"
security import "$work/dist.p12" -k "$chain" -P "$IOS_P12_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security
unset IOS_P12_PASSWORD
rm "$work/dist.p12"
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$chain" >/dev/null
security list-keychains -d user -s "$chain" "$HOME/Library/Keychains/login.keychain-db"
security cms -D -i "$work/profile.mobileprovision" > "$work/profile.plist"
security find-identity -v -p codesigning "$chain" > "$work/identities"
security find-identity -p codesigning "$chain" > "$work/all-identities"
uuid=$(python3 ci/profile.py "$work")
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$profiles"
profile="$profiles/$uuid.mobileprovision"
cp "$work/profile.mobileprovision" "$profile"

export LIVE_PROFILE_NAME="Lyt med Live TestFlight"
export LIVE_CERT=$(plutil -extract signingCertificate raw "$work/export.plist")
node ci/live-profile.mjs "$work/live.mobileprovision"
unset ASC_KEY_BASE64 ASC_KEY_ID ASC_ISSUER_ID
security cms -D -i "$work/live.mobileprovision" > "$work/live.plist"
live_uuid=$(python3 ci/profile.py "$work" live)
live_profile="$profiles/$live_uuid.mobileprovision"
cp "$work/live.mobileprovision" "$live_profile"

projects=(ios/*.xcodeproj)
[[ ${#projects[@]} == 1 && -d "${projects[0]}" ]]
project=${projects[0]}
scheme=$(basename "$project" .xcodeproj)
ruby -rxcodeproj - "$project" <<'RUBY'
project = Xcodeproj::Project.open(ARGV.fetch(0))
apps = project.targets.select { |t| t.product_type == 'com.apple.product-type.application' }
abort 'Forventede ét app-target' unless apps.length == 1
config = apps.first.build_configurations.find { |c| c.name == 'Release' }
config.build_settings.merge!(
  'CODE_SIGN_STYLE' => 'Manual',
  'DEVELOPMENT_TEAM' => ENV.fetch('TEAM_ID'),
  'CODE_SIGN_IDENTITY' => 'Apple Distribution',
  'CODE_SIGN_IDENTITY[sdk=iphoneos*]' => 'Apple Distribution',
  'PROVISIONING_PROFILE_SPECIFIER' => ENV.fetch('PROFILE_NAME')
)
load 'ci/live.rb'
add_live(project, apps.first)
project.save
RUBY
xcodebuild -workspace "ios/$scheme.xcworkspace" -scheme "$scheme" \
  -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$work/LytMed.xcarchive" archive
apps=("$work"/LytMed.xcarchive/Products/Applications/*.app)
[[ ${#apps[@]} == 1 ]]
app=${apps[0]}
[[ $(plutil -extract CFBundleIdentifier raw "$app/Info.plist") == "$BUNDLE_ID" ]]
[[ $(plutil -extract CFBundleVersion raw "$app/Info.plist") == "$GITHUB_RUN_NUMBER" ]]
test -s "$app/Lyt.bundle/vits-da/da_DK-talesyntese-medium.onnx"
cmp modules/lyt/ios/Lyt.bundle/words.json "$app/Lyt.bundle/words.json"
cmp modules/lyt/ios/Lyt.bundle/vits-da/espeak-ng-data/da_dict "$app/Lyt.bundle/vits-da/espeak-ng-data/da_dict"
cmp modules/lyt/ios/Lyt.bundle/licenses.json "$app/Lyt.bundle/licenses.json"
test ! -e "$app/Lyt.bundle/blik.json"
widget="$app/PlugIns/LytLive.appex"
[[ $(plutil -extract CFBundleIdentifier raw "$widget/Info.plist") == "$BUNDLE_ID.live" ]]
[[ $(plutil -extract CFBundleVersion raw "$widget/Info.plist") == "$GITHUB_RUN_NUMBER" ]]
python3 - "$app/Expo.plist" <<'PY'
import pathlib, plistlib, sys
path = pathlib.Path(sys.argv[1])
config = plistlib.loads(path.read_bytes()) if path.exists() else {}
if config.get('EXUpdatesEnabled', False) is not False or config.get('EXUpdatesURL') or config.get('EXUpdatesRequestHeaders'):
    sys.exit('Ekstern appkode er ikke tilladt')
print('Ingen ekstern kanal til iPhone-kode. Den indbyggede ordbog er kontrolleret.')
PY
[[ $(plutil -extract NSSupportsLiveActivities raw "$app/Info.plist") == true ]]
python3 ci/check-icon.py "$app"
codesign --verify --strict --deep "$app"
xcodebuild -exportArchive -archivePath "$work/LytMed.xcarchive" \
  -exportPath "$RUNNER_TEMP/lyt-export" -exportOptionsPlist "$work/export.plist"
