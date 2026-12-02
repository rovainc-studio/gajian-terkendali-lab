#!/usr/bin/env python3
"""Verify and package the protected v0.5.0 candidate for Pages Direct Upload."""

import argparse
import hashlib
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from zipfile import ZIP_STORED, ZipFile, ZipInfo

REPO = Path(__file__).resolve().parents[1]
ARCHIVE_NAME = "gt2-connected-v0.5.0"
STATIC = {
    "_headers": "alpha/_headers",
    "404.html": "alpha/404.html",
    "assets/google-sans-flex.woff2": "public/assets/google-sans-flex.woff2",
    "assets/solar.svg": "public/assets/solar.svg",
    **{f"licenses/{name}": f"public/licenses/{name}" for name in (
        "CC-BY-4.0.txt", "OFL.txt", "REACT-MIT.txt", "THIRD_PARTY_NOTICES.txt", "TRADEMARKS.txt",
    )},
}
FIXED = set(STATIC) | {"index.html"}
TEXT = FIXED - {"assets/google-sans-flex.woff2"}
BUNDLE = re.compile(r"assets/index-[A-Za-z0-9_-]+\.(js|css)")
FORBIDDEN = re.compile(
    rb"sourceMappingURL\s*=|-----BEGIN [A-Z ]*PRIVATE KEY-----|GOCSPX-[A-Za-z0-9_-]+|ya29\.[A-Za-z0-9_-]+"
)
MAX_FILE_BYTES = 25 * 1024 * 1024


def canonical_text(data, name):
    # A Windows checkout or a second text-mode copy can introduce CRLF or CRCRLF.
    # Only known static text assets enter this function. All other bytes are exact.
    normalized = re.sub(rb"\r{1,2}\n", b"\n", data)
    if b"\r" in normalized or b"\x00" in normalized:
        raise ValueError(f"Akhir baris atau teks tidak sah: {name}")
    try:
        normalized.decode("utf-8")
    except UnicodeDecodeError as error:
        raise ValueError(f"UTF-8 tidak sah: {name}") from error
    return normalized


def linked(path):
    return path.is_symlink() or getattr(path, "is_junction", lambda: False)()


def verify(root, sources=REPO):
    if not root.is_dir() or linked(root):
        raise ValueError("Buat dist-v050-https terlebih dahulu.")
    assets = {}
    for item in sorted(root.rglob("*")):
        name = item.relative_to(root).as_posix()
        if linked(item):
            raise ValueError(f"Symlink atau junction tidak diizinkan: {name}")
        if item.is_dir():
            if name not in {"assets", "licenses"}:
                raise ValueError(f"Direktori di luar allowlist: {name}")
            continue
        if name not in FIXED and not BUNDLE.fullmatch(name):
            raise ValueError(f"File di luar allowlist: {name}")
        if not item.is_file() or not 0 < item.stat().st_size <= MAX_FILE_BYTES:
            raise ValueError(f"Ukuran atau jenis file tidak sah: {name}")
        data = item.read_bytes()
        if item.suffix in {".js", ".css", ".html"} and FORBIDDEN.search(data):
            raise ValueError(f"Marker kredensial atau sourcemap ditemukan: {name}")
        assets[name] = canonical_text(data, name) if name in TEXT else data

    if missing := FIXED - assets.keys():
        raise ValueError(f"File wajib hilang: {sorted(missing)}")
    for name, relative in STATIC.items():
        original = (sources / relative).read_bytes()
        expected = canonical_text(original, relative) if name in TEXT else original
        if assets[name] != expected:
            raise ValueError(f"Aset, lisensi atau respons statis berbeda dari sumber: {name}")

    bundles = {}
    for extension in ("js", "css"):
        matches = [name for name in assets if BUNDLE.fullmatch(name) and name.endswith("." + extension)]
        if len(matches) != 1:
            raise ValueError(f"Harus ada satu bundle {extension} dalam artefak.")
        bundles[extension] = "/" + matches[0]
    relative = "alpha-v050/index.html"
    template = canonical_text((sources / relative).read_bytes(), relative)
    entry = b'    <script type="module" src="/entry.ts"></script>\n'
    if template.count(entry) != 1 or template.count(b"  </head>") != 1:
        raise ValueError("Template entry tidak sah.")
    expected = template.replace(entry, b"").replace(
        b"  </head>",
        (f'    <script type="module" crossorigin src="{bundles["js"]}"></script>\n'
         f'    <link rel="stylesheet" crossorigin href="{bundles["css"]}">\n'
         "  </head>").encode("utf-8"),
    )
    if assets["index.html"] != expected:
        raise ValueError("Entry harus sama dengan template dan dua bundle lokal.")
    return assets


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def package(root, destination, sources=REPO):
    output = destination.resolve()
    if output == root.resolve() or root.resolve() in output.parents:
        raise ValueError("Simpan paket di luar dist-v050-https.")
    assets = verify(root, sources)
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output) as folder:
        staging = Path(folder)
        archive = staging / f"{ARCHIVE_NAME}.zip"
        manifest = staging / f"{ARCHIVE_NAME}.manifest.txt"
        checksum = staging / f"{ARCHIVE_NAME}.sha256"
        with ZipFile(archive, "w", compression=ZIP_STORED) as zipped:
            for name, data in sorted(assets.items()):
                info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                zipped.writestr(info, data)
        manifest.write_bytes(("SHA-256" + " " * 58 + "Bytes  Path\n" + "".join(
            f"{sha256(data)}  {len(data):>7}  {name}\n" for name, data in sorted(assets.items())
        )).encode("utf-8"))
        digest = f"{sha256(archive.read_bytes())}  {archive.name}\n"
        checksum.write_bytes(digest.encode("ascii"))
        for file in (archive, manifest, checksum):
            file.replace(output / file.name)
    return digest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--dist", type=Path, default=REPO / "dist-v050-https")
    args = parser.parse_args()
    try:
        print(package(args.dist, args.output), end="")
    except ValueError as error:
        raise SystemExit(str(error)) from error
