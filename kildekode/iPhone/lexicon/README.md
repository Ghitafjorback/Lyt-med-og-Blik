# Lokal udtale i Lyt med 1.1.0

Piper bruger det danske da_dict i eSpeak NG. Kør fra iPhone med Python 3.11 eller nyere og eSpeak NG 1.52.0.

    python lexicon/build.py nst-da.lex cmudict.dict sti/til/espeak-ng.dll

- [Dansk NST](https://www.nb.no/sprakbanken/ressurskatalog/en/oai-nb-no-sbr-26/) i Windows-1252, CC0. SHA-256 e60f5ecd3c79df8ac0d651eb669acfcc715af557e424b66898c0dc0b5e9c2984.
- [CMUdict](https://github.com/cmusphinx/cmudict) i UTF-8. SHA-256 81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22. Licensen følger med i Lyt.bundle/licenses.json.
- base.da er den danske ordbog fra den oprindelige stemmepakke. nst-map.json indeholder de faste omregninger fra NST til modellens lydskrift, herunder lydens naboer, estimeret hyppighed og antal observationer.

Begge kilder læses i deres helhed. Kun entydige danske navneord med tilstrækkelig sikker omregning og udvalgte engelske opslag med stort begyndelsesbogstav tilføjes. Eksisterende poster og udtaleregler har forrang. Korte ord og mange flertydige navne beholder deres hidtidige udtale. Store bogstaver alene afgør ikke et ords sprog med sikkerhed.

Resultatet i denne version har 34.150 nye danske og 104.336 nye engelske opslag. Tjek SHA-256 63272da8be023b0271f38ab17b759bf5176ac0030328d2e07ddb8308176bb757 og kør npm test. Kun den færdige da_dict lægges i appens stemmepakke. Den signerede words.json håndterer fortsat korte rettelser før lydskrift.
