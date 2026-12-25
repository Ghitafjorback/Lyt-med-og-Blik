#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Kør i en ren kopi på en Mac. Opretter projektet uden at signere eller sende det.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -e ios ]]; then
  echo 'Mappen ios findes allerede. Brug en ren kopi, så du bevarer dine ændringer.' >&2
  exit 1
fi
export SHERPA_ONNX_DISABLE_LIBARCHIVE=1 SHERPA_ONNX_DISABLE_FFMPEG=1
export CI=1 EXPO_NO_TELEMETRY=1
export BUNDLE_ID=$(node -p "require('./app.json').expo.ios.bundleIdentifier")
export GITHUB_RUN_NUMBER=$(node -p "require('./app.json').expo.ios.buildNumber")
export TEAM_ID="" LIVE_PROFILE_NAME=""
ruby -rxcodeproj -e 'puts Xcodeproj::VERSION'
if [[ ! -s modules/lyt/ios/Lyt.bundle/vits-da/da_DK-talesyntese-medium.onnx ]]; then
  python3 ci/hent-stemme.py
fi
npm ci
npm test
npx --no-install expo prebuild --platform ios --no-install
pkg=node_modules/react-native-sherpa-onnx
tag=sherpa-onnx-ios-v1.12.35-1
grep -Fxq "$tag" "$pkg/third_party/sherpa-onnx-prebuilt/IOS_RELEASE_TAG"
dest="$pkg/ios/Frameworks"
temp=$(mktemp -d)
zip="$temp/sherpa.zip"
curl --retry 3 -fsSL "https://github.com/XDcobra/react-native-sherpa-onnx/releases/download/$tag/sherpa_onnx.xcframework.zip" -o "$zip"
echo "55ed9165dbae9d4ade73451dadd980cbf0a126146829a353ed87e167720f256f  $zip" | shasum -a 256 -c -
mkdir -p "$dest"
unzip -qo "$zip" -d "$dest"
if [[ -d "$dest/sherpa-onnx.xcframework" ]]; then
  mv "$dest/sherpa-onnx.xcframework" "$dest/sherpa_onnx.xcframework"
fi
test -d "$dest/sherpa_onnx.xcframework"
echo "1.12.35-1" > "$dest/.framework-version-sherpa-onnx"
(cd ios && pod install)
ruby -rxcodeproj - <<'RUBY'
load 'ci/live.rb'
project = Xcodeproj::Project.open(Dir.glob('ios/*.xcodeproj').fetch(0))
apps = project.targets.select { |t| t.product_type == 'com.apple.product-type.application' }
abort 'Forventede ét app-target' unless apps.length == 1
add_live(project, apps.first)
widget = project.targets.find { |t| t.name == 'LytLive' }
widget.build_configurations.each do |config|
  settings = config.build_settings
  settings.delete_if { |key, _| key.start_with?('CODE_SIGN_IDENTITY', 'PROVISIONING_PROFILE', 'DEVELOPMENT_TEAM') }
  settings['CODE_SIGN_STYLE'] = 'Automatic'
end
project.save
RUBY
echo 'Åbn ios/*.xcworkspace i Xcode. Vælg dit eget team til appen og LytLive.'
