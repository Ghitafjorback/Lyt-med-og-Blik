"""Hent de originale danske stemmedata til Lyt med. Kræver Python 3.10+."""
# SPDX-License-Identifier: GPL-3.0-or-later
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import shutil
import tarfile
import tempfile
import urllib.request

NAME = "vits-piper-da_DK-talesyntese-medium"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/{NAME}.tar.bz2"
SHA256 = "f2e2cbcdb2b21e76f93635b35105d07b37997ace434d7289d04b689a97c19bd0"
TARGET = Path(__file__).resolve().parents[1] / "modules/lyt/ios/Lyt.bundle/vits-da"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", nargs="?", type=Path, help="En lokal kopi af den originale tar.bz2-fil")
    args = parser.parse_args()
    if TARGET.exists() or TARGET.is_symlink():
        parser.error(f"{TARGET} findes allerede. Dine filer er bevaret.")
    with tempfile.TemporaryDirectory(dir=TARGET.parent) as tmp:
        archive = Path(tmp) / "stemme.tar.bz2"
        if args.archive is not None:
            shutil.copyfile(args.archive, archive)
        else:
            with urllib.request.urlopen(URL, timeout=90) as src, archive.open("xb") as dest:
                shutil.copyfileobj(src, dest)
        digest = hashlib.sha256()
        with archive.open("rb") as src:
            for chunk in iter(lambda: src.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != SHA256:
            parser.error("Stemmepakkens SHA-256 passer ikke. Pakken er afvist.")
        data = Path(tmp) / "data"
        count = 0
        with tarfile.open(archive, "r:bz2") as src:
            for item in src:
                if item.isdir():
                    continue
                path = PurePosixPath(item.name).relative_to(NAME)
                if not item.isfile() or ".." in path.parts or "\\" in item.name or ":" in item.name:
                    parser.error("Uventet fil i stemmepakken.")
                out = data.joinpath(*path.parts)
                out.parent.mkdir(parents=True, exist_ok=True)
                with src.extractfile(item) as raw, out.open("xb") as dest:
                    shutil.copyfileobj(raw, dest)
                count += 1
        if count != 359 or not (data / "da_DK-talesyntese-medium.onnx").is_file():
            parser.error("Ufuldstændig stemmepakke.")
        supplement = Path(__file__).resolve().parents[1] / "lexicon" / "da_dict"
        if hashlib.sha256(supplement.read_bytes()).hexdigest() != "63272da8be023b0271f38ab17b759bf5176ac0030328d2e07ddb8308176bb757":
            parser.error("Den udvidede danske ordbog passer ikke til version 1.1.0.")
        shutil.copyfile(supplement, data / "espeak-ng-data" / "da_dict")
        data.rename(TARGET)
        print(f"Installerede {count} filer i {TARGET}")


if __name__ == "__main__":
    main()
