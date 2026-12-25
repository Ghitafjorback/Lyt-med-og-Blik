$ErrorActionPreference='Stop'
$tool="$env:ANDROID_HOME\build-tools\37.0.0"
$jar="$env:ANDROID_HOME\platforms\android-37.0\android.jar"
$out=Join-Path $env:TEMP "LytCheck-$([guid]::NewGuid().ToString('N'))"
$dir = "$env:LOCALAPPDATA\LytMed\Signing"
New-Item $out -ItemType Directory | Out-Null
if ((adb -s emulator-5574 emu avd name | Select-Object -First 1).Trim() -ne 'LytMed_Test') {throw 'Expected dedicated emulator'}
Push-Location $out
try {
  javac -encoding UTF-8 --release 11 -classpath $jar -d . "$PSScriptRoot\Check.java"
  if ($LASTEXITCODE) {throw 'javac'}
  & "$tool\d8.bat" --lib $jar --min-api 26 --output . dk/fjorback/lytmed/check/Check.class
  if ($LASTEXITCODE) {throw 'dex'}
  & "$tool\aapt2.exe" link -I $jar --manifest "$PSScriptRoot\AndroidManifest.xml" -o base.apk
  if ($LASTEXITCODE) {throw 'manifest'}
  jar uf base.apk classes.dex
  & "$tool\zipalign.exe" -f 4 base.apk aligned.apk
  $env:LYT_PASS=[System.Net.NetworkCredential]::new('',(ConvertTo-SecureString (Get-Content "$dir\password.dpapi"))).Password
  & "$tool\apksigner.bat" sign --ks "$dir\lytmed.p12" --ks-pass env:LYT_PASS --out test.apk aligned.apk
  if ($LASTEXITCODE) {throw 'sign'}
  Remove-Item Env:LYT_PASS
  adb -s emulator-5574 install -r test.apk
  if ($LASTEXITCODE) {throw 'install'}
  adb -s emulator-5574 shell pm grant dk.fjorback.lytmed android.permission.CAMERA
  $output=adb -s emulator-5574 shell am instrument -w dk.fjorback.lytmed.check/.Check
  $output
  if (!($output -match 'INSTRUMENTATION_CODE: -1')) {throw 'Check failed'}
} finally {
  Remove-Item Env:LYT_PASS -ErrorAction SilentlyContinue
  adb -s emulator-5574 uninstall dk.fjorback.lytmed.check
  Pop-Location
}
