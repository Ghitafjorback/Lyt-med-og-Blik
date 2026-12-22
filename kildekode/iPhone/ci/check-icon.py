"""Run from iPhone/. With an archive, check the generated assets as well."""
import json
import plistlib
import struct
import sys
from pathlib import Path


def check(condition, message):
    if not condition:
        sys.exit(message)


def png(path):
    data = path.read_bytes()
    check(data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR", "Forventede PNG.")
    check(struct.unpack(">II", data[16:24]) == (1024, 1024), "Ikonet skal være 1024 × 1024.")
    check(data[25] == 2, "Forventede et RGB-ikon uden alfakanal.")
    pos = 8
    while pos < len(data):
        check(data[pos+4:pos+8] != b"tRNS", "Ikonet indeholder gennemsigtighed.")
        pos += 12 + int.from_bytes(data[pos:pos+4], "big")
    return data


config = json.loads(Path("app.json").read_text())["expo"]
icon = Path(config["ios"].get("icon", config["icon"]))
check(png(icon) == Path("../Design/Lyt-med.png").read_bytes(), "Ikonet afviger fra designfilen.")
print("Kildeikonet matcher Lyt med.")
if len(sys.argv) > 1:
    app = Path(sys.argv[1])
    info = plistlib.loads((app / "Info.plist").read_bytes())
    primary = info.get("CFBundleIcons", {}).get("CFBundlePrimaryIcon", {})
    name = primary.get("CFBundleIconName")
    check(name == "AppIcon", "AppIcon mangler i arkivets Info.plist.")
    check((app / "Assets.car").stat().st_size > 0, "Intet kompileret aktivkatalog.")
    catalogs = list(Path("ios").glob("*/Images.xcassets/AppIcon.appiconset"))
    check(len(catalogs) == 1, "Kunne ikke identificere ét ikonsæt.")
    items = json.loads((catalogs[0] / "Contents.json").read_text())["images"]
    main = [item for item in items if not item.get("appearances") and item.get("filename")]
    check(len(main) == 1, "Kunne ikke identificere standardikonet.")
    png(catalogs[0] / main[0]["filename"])
    print("Xcode-projektets ikon og arkivets ikonreference er kontrolleret.")
