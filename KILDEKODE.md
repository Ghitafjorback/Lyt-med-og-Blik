# Kildekode til Lyt med

[Se iPhone-appen](kildekode/iPhone) · [Læs GNU GPL](LICENSE) · [Se øvrige licenser](LICENSER.md)

## Version 1.1.0 · 28. december 2026

- [iPhone, build 21](https://github.com/Ghitafjorback/Lyt-med-og-Blik/tree/ios-1.1.0-build-21/kildekode/iPhone) · [Hent kildekoden](https://github.com/Ghitafjorback/Lyt-med-og-Blik/archive/refs/tags/ios-1.1.0-build-21.zip)
- [Android, versionskode 2](https://github.com/Ghitafjorback/Lyt-med-og-Blik/tree/android-1.1.0-build-2/kildekode/Android) · [Hent kildekoden](https://github.com/Ghitafjorback/Lyt-med-og-Blik/archive/refs/tags/android-1.1.0-build-2.zip)

Telefonen husker et manuelt tv-udsnit, indtil du vælger automatisk søgning. Blik understøtter manuel markering fra Blik 8. Lyt viser som standard den tekst, der bliver læst op. På iPhone stopper liveaktiviteten ved pause.

Begge udgaver bruger en udvidet ordbog til dansk Piper. Hentescriptet i hver mappe kontrollerer den originale stemmepakke og installerer den tilhørende ordbog. Brug en ren mappe. Se [byggevejledningen til ordbogen](kildekode/iPhone/lexicon/README.md) og [licenserne](LICENSER.md). De tidligere versioner findes nedenfor.

## Android 1.0.0, versionskode 1

[Hent koden til Android som ZIP](https://github.com/Ghitafjorback/Lyt-med-og-Blik/archive/refs/tags/android-1.0.0-build-1.zip) eller [se den på GitHub](https://github.com/Ghitafjorback/Lyt-med-og-Blik/tree/android-1.0.0-build-1/kildekode/Android). Du finder licenser i appen under **Indstillinger → Licenser**.

Lyt med til Android bruger den samme danske stemme, eSpeak NG og Sherpa-ONNX som beskrevet nedenfor. [Android-scriptet](kildekode/Android/modules/lyt/android/prepare.cjs) henter [Sherpa-ONNX 1.12.35 til Android](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.35) og kontrollerer filens SHA-256. Se [Android-modulets afhængigheder](kildekode/Android/modules/lyt/android/build.gradle) og [npm-pakkerne](kildekode/Android/package-lock.json). Google ML Kit til tekstgenkendelse er omfattet af [Googles vilkår](https://developers.google.com/ml-kit/terms). Appens licens omfatter ikke Googles bibliotek.

### Byg Android-appen på Windows

Pak arkivet ud i en kort sti. Brug Node.js, Python 3.10 eller nyere, PowerShell 7 og Android Studio med SDK 37.0, Build Tools 37.0.0, CMake 3.22.1, NDK 27.1.12297006 og JBR. Kør fra den udpakkede mappe.

```powershell
cd kildekode/Android
python ci/hent-stemme.py
pwsh -File ci/play-test.ps1 -Prepare
npm test
```

Byggescriptet opretter ved første kørsel din egen lokale signeringsnøgle i Windows-brugerens lokale appdata under `LytMed\Signing`. Hold nøglen privat. APK- og AAB-filerne ligger i `android/app/build/outputs`. Scriptet uploader ingenting. Brug eget pakkenavn, hvis du vil distribuere din udgave.

Android-kopien fra den 25. december 2026 indeholder fælles appkode, Android-modulet og byggeopskriften. Som på iPhone er det interne npm-navn ændret og kontooplysninger, signeringsnøgler og interne testeksempler udeladt. Stemmefiler, biblioteker og det genererede projekt hentes eller oprettes under bygningen.

## iPhone

**Version 1.0.0, build 18**

[Hent koden til build 18 som ZIP](https://github.com/Ghitafjorback/Lyt-med-og-Blik/archive/refs/tags/ios-1.0.0-build-18.zip) eller [se den på GitHub](https://github.com/Ghitafjorback/Lyt-med-og-Blik/tree/ios-1.0.0-build-18/kildekode).

I build 18 finder du licenserne under **Indstillinger → Licenser**. Den 22. december 2026 tilføjede vi licenssiden, dansk hjælpetekst og en kontrol af licensfilen i byggeprocessen.

**Version 1.0.0, TestFlight build 15**

[Hent koden til build 15 som ZIP](https://github.com/Ghitafjorback/Lyt-med-og-Blik/archive/refs/tags/ios-1.0.0-build-15.zip) eller [se den på GitHub](https://github.com/Ghitafjorback/Lyt-med-og-Blik/tree/ios-1.0.0-build-15/kildekode).

## Dine rettigheder

Lyt med © 2026 Ghita Maria Fjorback. Du må bruge, undersøge, ændre og dele programmet efter [GNU General Public License, version 3](LICENSE) eller en senere version efter eget valg. Programmet leveres uden garanti i det omfang, loven tillader det. Bevar ophavsretsoplysninger og licenser, og markér og datér dine ændringer, når du deler en ændret udgave. Når du deler appen, skal modtagerne også have adgang til den tilhørende kildekode efter licensen.

Lyt med bruger eSpeak NG til at omsætte tekst til sproglyde. eSpeak NG © Jonathan Duddington, Reece H. Dunn og øvrige bidragydere er også udgivet under GNU GPL version 3 eller nyere. De enkelte biblioteker har egne licenser. Se [licensteksterne](LICENSER.md) og de medfølgende filer i de oprindelige kilder.

## Kilder til tale og udtale

* **eSpeak NG**. [Hent den komplette kildekode som ZIP](kildekode/biblioteker/espeak-ng-f6fed6c.zip) eller [se den anvendte udgave](https://github.com/csukuangfj/espeak-ng/tree/f6fed6c58b5e0998b8e68c6610125e2d07d595a7). ZIP-filen er en uændret kopi af det arkiv, som [Sherpas byggefil](https://github.com/k2-fsa/sherpa-onnx/blob/v1.12.35/cmake/espeak-ng-for-piper.cmake) angiver. Den indeholder blandt andet regler, ordbogskilder og fonemdata i `dictsource` og `phsource`.
* **piper-phonemize**. [Kildekode som ZIP](https://codeload.github.com/csukuangfj/piper-phonemize/zip/78a788e0b719013401572d70fef372e77bff8e43) · [byggefil](https://github.com/k2-fsa/sherpa-onnx/blob/v1.12.35/cmake/piper-phonemize.cmake).
* **Sherpa-ONNX 1.12.35**. [Kildekode som ZIP](https://codeload.github.com/k2-fsa/sherpa-onnx/zip/v1.12.35) · [præcis version](https://github.com/k2-fsa/sherpa-onnx/tree/21473b6bd2f3ed317426b05f27bab09fd160d0a0).
* **iOS-biblioteket**. [Byggescripts som ZIP](https://codeload.github.com/XDcobra/react-native-sherpa-onnx/zip/5ad2a8d5793fdf3edf960cd9f210915c8c2162dd) · [opskrift med iOS-tilpasninger](https://github.com/XDcobra/react-native-sherpa-onnx/blob/5ad2a8d5793fdf3edf960cd9f210915c8c2162dd/.github/workflows/framework-sherpa-onnx-ios-framework.yml) · [færdigt bibliotek](https://github.com/XDcobra/react-native-sherpa-onnx/releases/tag/sherpa-onnx-ios-v1.12.35-1). Ved genbygning skal Sherpa-koden ovenfor ligge i `third_party/sherpa-onnx`. Brug samme indstillinger som i opskriften, inklusive `build-ios-patched.sh` og [ONNX Runtime 1.24.2](https://github.com/microsoft/onnxruntime/tree/v1.24.2). Du kan bruge din egen udgave af biblioteket ved at tilpasse URL og kontrolsum i det lokale byggescript.
* **JavaScript og React Native**. [Pakkelisten](kildekode/iPhone/package-lock.json) indeholder versioner, kildeadresser og kontrolsummer for npm-pakkerne, herunder React Native Sherpa ONNX 0.4.4. CocoaPods installerer de tilhørende iOS-moduler.
* **Dansk Piper**. [Hent den originale stemmepakke](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-da_DK-talesyntese-medium.tar.bz2) med stemmemodel, `MODEL_CARD`, tokens og eSpeak-data. [Hentescriptet](kildekode/iPhone/ci/hent-stemme.py) kontrollerer pakken og lægger de 359 filer på plads lokalt. Stemmemodellen er en separat ressource. Appens GPL-licens giver ingen ekstra rettigheder til modellen. Se også [modellens oplysninger](https://huggingface.co/rhasspy/piper-voices/blob/main/da/da_DK/talesyntese/medium/MODEL_CARD).

Du kan [melde et defekt link her](https://github.com/Ghitafjorback/Lyt-med-og-Blik/issues).

## Byg din egen iPhone-kopi

Download den ønskede version, og pak den ud. Til test af JavaScript-koden skal du bruge Node.js 24. Kør fra projektets rod.

```sh
cd kildekode/iPhone
npm ci
npm test
```

Til en iPhone skal du bruge en Mac med Xcode, CocoaPods, Ruby med pakken `xcodeproj` og Python 3.10 eller nyere. Byggeopskriften til build 15 bruger Xcode 27.2.

1. Vælg et unikt bundle-ID i `app.json` under `expo.ios.bundleIdentifier`, hvis du skal signere med dit eget team. Vælg også byggenummer i `expo.ios.buildNumber`.
2. Kør `bash ci/klargoer-ios.sh` fra mappen `kildekode/iPhone` i en ren kopi. Scriptet henter stemme og biblioteker, kører testene, genererer iOS-projektet og tilføjer LytLive. Har du allerede hentet stemmepakken, kan du først køre `python3 ci/hent-stemme.py /sti/til/fil.tar.bz2`.
3. Åbn filen med endelsen `.xcworkspace` i mappen `ios`. Vælg dit team og automatisk signering til både appen og LytLive. Sørg for, at profilen understøtter Hotspot Configuration. Vælg en iPhone som destination i Xcode, og tryk på Run. Vælg Release, hvis appen skal køre uden en lokal udviklingsserver.

[Den oprindelige byggeopskrift](kildekode/.github/workflows/ios.yml) og [scripts til signering og eksport](kildekode/iPhone/ci) viser, hvordan TestFlight-pakken bygges. Opskriften ligger som reference. Den henter byggenummeret fra GitHub Actions og forventer, at stemmefilerne ligger klar fra starten. Det lokale script klargør projektet uden adgang til udgiverens Apple-konto og uploader ingenting.

## Om den offentlige kopi

Den 22. december 2026 blev iPhone-koden gjort tilgængelig under GNU GPL version 3 eller nyere. I den offentlige kopi er udgiverens team-ID erstattet af en variabel, Expo-kontotilknytningen udeladt og det interne npm-navn ændret til `lyt-med`. Licensfelterne i det lokale iOS-modul er opdateret. Der er tilføjet et hentescript og et lokalt byggescript. Signeringsnøgler, kontooplysninger og interne testeksempler med undertekster indgår ikke.

Den indbyggede udtaleordbog følger med i `words.json`. Den offentlige nøgle i `Pi/lyt-iphone/release.pub` bruges til at kontrollere signaturen. Blik er et separat kamera. Appen kan bruge iPhonens kamera alene.
