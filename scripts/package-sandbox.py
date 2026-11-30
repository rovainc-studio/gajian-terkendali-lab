#!/usr/bin/env python3
"""Verify the sandbox artifact and package it with fixed ZIP metadata."""

import hashlib
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZipInfo

STAGED = Path(__file__).resolve().parents[1] / "dist-sandbox"
FIXED = {
    "index.html", "404.html", "_headers",
    "assets/google-sans-flex.woff2", "assets/solar.svg",
    "licenses/CC-BY-4.0.txt", "licenses/OFL.txt", "licenses/REACT-MIT.txt",
    "licenses/THIRD_PARTY_NOTICES.txt", "licenses/TRADEMARKS.txt",
}
BUNDLE_NAME = re.compile(r"assets/index-[A-Za-z0-9_-]+\.(js|css)")
FORBIDDEN_TEXT = re.compile(
    rb"sourceMappingURL|localStorage|sessionStorage|VITE_GOOGLE_CLIENT_ID|"
    rb"(?:accounts|sheets|drive)\.google(?:apis)?\.com|-----BEGIN [A-Z ]*PRIVATE KEY-----"
)
MAX_FILE_BYTES = 25 * 1024 * 1024
ARCHIVE_NAME = "gt2-v0.4.0-sandbox"


def sha256(content):
    return hashlib.sha256(content).hexdigest()


def main(destination):
    output = Path(destination).resolve()
    if output == STAGED or STAGED in output.parents:
        raise SystemExit("Choose an output directory outside dist-sandbox.")

    assets = {}
    for item in sorted(STAGED.rglob("*")):
        if item.is_symlink():
            raise SystemExit(f"Unexpected symbolic link: {item}")
        if item.is_dir():
            continue
        name = item.relative_to(STAGED).as_posix()
        if name not in FIXED and not BUNDLE_NAME.fullmatch(name):
            raise SystemExit(f"Unexpected artifact file: {name}")
        if not item.is_file() or item.stat().st_size > MAX_FILE_BYTES:
            raise SystemExit(f"Unsupported artifact file: {name}")
        data = item.read_bytes()
        if item.suffix in {".html", ".js", ".css"} and FORBIDDEN_TEXT.search(data):
            raise SystemExit(f"Forbidden runtime marker: {name}")
        assets[name] = data

    html = assets.get("index.html", b"")
    for extension in ("js", "css"):
        bundles = [name for name in assets if BUNDLE_NAME.fullmatch(name) and name.endswith("." + extension)]
        if len(bundles) != 1 or b'"/' + bundles[0].encode() + b'"' not in html:
            raise SystemExit(f"Expected one emitted {extension} bundle referenced by index.html.")
    if FIXED - assets.keys():
        raise SystemExit(f"Missing files: {sorted(FIXED - assets.keys())}")

    output.mkdir(parents=True, exist_ok=True)
    artifact = output / f"{ARCHIVE_NAME}.zip"
    with ZipFile(artifact, "w") as archive:
        for name, data in sorted(assets.items()):
            entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)

    rows = [f"{sha256(data)}  {len(data):>7}  {name}" for name, data in sorted(assets.items())]
    (output / f"{ARCHIVE_NAME}.manifest.txt").write_bytes(
        ("SHA-256" + " " * 58 + "Bytes  Path\n" + "\n".join(rows) + "\n").encode()
    )
    checksum = f"{sha256(artifact.read_bytes())}  {artifact.name}\n"
    (output / f"{ARCHIVE_NAME}.sha256").write_bytes(checksum.encode())
    print(checksum, end="")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 scripts/package-sandbox.py OUTPUT_DIRECTORY")
    main(sys.argv[1])
