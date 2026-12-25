"""Validate the existing profile against the imported signing identity."""
import datetime
import hashlib
import os
import pathlib
import plistlib
import re
import sys
import uuid

work = pathlib.Path(sys.argv[1])
team = os.environ["TEAM_ID"]
bundle = os.environ["BUNDLE_ID"]
name = os.environ["PROFILE_NAME"]
live = sys.argv[2:] == ["live"]
if live:
    bundle += ".live"
    name = os.environ["LIVE_PROFILE_NAME"]
profile = plistlib.loads((work / ("live.plist" if live else "profile.plist")).read_bytes())
entitlements = profile["Entitlements"]
if profile["Name"] != name or profile["TeamIdentifier"] != [team]:
    sys.exit("Forkert profilnavn eller Apple-team.")
if entitlements["application-identifier"] != team + "." + bundle:
    sys.exit("Profilen gælder et andet app-id.")
if not live and not entitlements.get("com.apple.developer.networking.HotspotConfiguration"):
    sys.exit("Profilen mangler Hotspot Configuration til boksens Wi-Fi.")
if (entitlements.get("get-task-allow") or profile.get("ProvisionedDevices")
        or profile.get("ProvisionsAllDevices") or not entitlements.get("beta-reports-active")):
    sys.exit("Der kræves en App Store Connect-distributionsprofil.")
if profile["ExpirationDate"].replace(tzinfo=datetime.timezone.utc) <= datetime.datetime.now(datetime.timezone.utc):
    sys.exit("Profilen er udløbet.")
identities = (work / "identities").read_text()
def fingerprints(report):
    return set(re.findall(r'\b[A-F0-9]{40}\b', report.upper()))

valid = fingerprints(identities)
matches = [hashlib.sha1(cert).hexdigest().upper() for cert in profile["DeveloperCertificates"]]
if not valid.intersection(matches):
    report = (work / "all-identities").read_text()
    errors = sorted(set(re.findall(r'\b(?:CSSMERR_|errSec)\w+', report)))
    sys.exit(f"Gyldige identiteter: {len(valid)}. Profilmatch inkl. ugyldige: "
             f"{len(fingerprints(report).intersection(matches))}. Apple: {errors}")
matches = [fingerprint for fingerprint in matches if fingerprint in valid]
if len(matches) != 1:
    sys.exit("Ingen entydig gyldig signeringsidentitet med privat nøgle matcher profilen.")
options = {
    "method": "app-store-connect", "destination": "export", "teamID": team,
    "signingStyle": "manual", "signingCertificate": matches[0],
    "provisioningProfiles": {bundle: name}, "manageAppVersionAndBuildNumber": False,
}
if live:
    options = plistlib.loads((work / "export.plist").read_bytes())
    if options["signingCertificate"] != matches[0]:
        sys.exit("Live-profilen bruger en anden identitet.")
    options["provisioningProfiles"][bundle] = name
(work / "export.plist").write_bytes(plistlib.dumps(options))
print(str(uuid.UUID(profile["UUID"])).upper())
