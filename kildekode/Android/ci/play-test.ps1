# Windows, PowerShell 7. Uses only a local upload key and never calls Play.
param([string]$Architectures = 'arm64-v8a,x86_64,armeabi-v7a', [switch]$Prepare)
$ErrorActionPreference='Stop'
$root = (Resolve-Path "$PSScriptRoot\..").Path
Push-Location $root
try {
  if (!$env:JAVA_HOME) { $env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr' }
  if (!$env:ANDROID_HOME) { $env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk" }
  $env:CI='1'
  if ($Prepare -or !(Test-Path 'android\gradlew.bat')) {
    npm.cmd ci
    if ($LASTEXITCODE) {throw 'npm ci'}
    npm.cmd run android:prepare
    if ($LASTEXITCODE) {throw 'Sherpa'}
    npx.cmd expo prebuild -p android --no-install
    if ($LASTEXITCODE) {throw 'Prebuild'}
  }
  # Keep generated C++ paths short enough for Ninja on Windows.
  $file = Resolve-Path 'android\app\build.gradle'
  $body = [IO.File]::ReadAllText($file)
  if (!$body.Contains('CMAKE_OBJECT_PATH_MAX')) {
    $body = $body.Replace('defaultConfig {','defaultConfig {
        externalNativeBuild { cmake { arguments "-DCMAKE_OBJECT_PATH_MAX=242" } }')
    [IO.File]::WriteAllText($file,$body)
  }
  $dir = "$env:LOCALAPPDATA\LytMed\Signing"
  $key = "$dir\lytmed.p12"
  $secret = "$dir\password.dpapi"
  if (!(Test-Path $dir)) {New-Item $dir -ItemType Directory | Out-Null}
  if (!(Test-Path $secret) -and !(Test-Path $key)) {
    $env:LYT_PASS = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36))
    ConvertTo-SecureString $env:LYT_PASS -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $secret
    & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -alias lytmed -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Lyt med" -keystore $key -storepass:env LYT_PASS -keypass:env LYT_PASS
    if ($LASTEXITCODE) {throw 'Key generation failed'}
  }
  if (!(Test-Path $key)) {throw 'Restore original upload key'}
  $env:LYT_PASS = [System.Net.NetworkCredential]::new('',(ConvertTo-SecureString (Get-Content $secret))).Password
  $options = @{'store.file'=$key;'store.password'=$env:LYT_PASS;'key.alias'='lytmed';'key.password'=$env:LYT_PASS}
  foreach ($name in $options.Keys) {Set-Item "Env:ORG_GRADLE_PROJECT_android.injected.signing.$name" $options[$name]}
  Set-Location android
  .\gradlew.bat :app:bundleRelease :app:assembleRelease --console=plain --max-workers=4 "-PreactNativeArchitectures=$Architectures" -x lintVitalRelease
  if ($LASTEXITCODE) {throw 'Android build failed'}
  $apk='app\build\outputs\apk\release\app-release.apk'
  $aab='app\build\outputs\bundle\release\app-release.aab'
  $cert = & "$env:ANDROID_HOME\build-tools\37.0.0\apksigner.bat" verify --print-certs $apk
  if ($LASTEXITCODE -or !($cert -match 'CN=Lyt med')) {throw 'Unexpected APK signing key'}
  $cert | Select-Object -First 2
  & "$env:JAVA_HOME\bin\jarsigner.exe" -verify $aab
  if ($LASTEXITCODE) {throw 'Invalid bundle signature'}
  $bundleCert = & "$env:JAVA_HOME\bin\keytool.exe" -printcert -jarfile $aab
  if ($LASTEXITCODE -or !($bundleCert -match 'CN=Lyt med')) {throw 'Unexpected AAB signing key'}
} finally {
  foreach ($name in $options.Keys) {Remove-Item "Env:ORG_GRADLE_PROJECT_android.injected.signing.$name" -ErrorAction SilentlyContinue}
  Remove-Item Env:LYT_PASS -ErrorAction SilentlyContinue
  Pop-Location
}
