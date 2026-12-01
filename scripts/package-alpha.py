#!/usr/bin/env python3
"""Package the verified Connected Alpha Pages artifact with reproducible metadata."""

import argparse
import hashlib
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo

REPO = Path(__file__).resolve().parents[1]
STAGED = REPO / "dist-alpha"
ARCHIVE_NAME = "gt2-connected-alpha"
FIXED = {
    "index.html", "404.html", "_headers",
    "assets/google-sans-flex.woff2", "assets/solar.svg",
    "licenses/CC-BY-4.0.txt", "licenses/OFL.txt", "licenses/REACT-MIT.txt",
    "licenses/THIRD_PARTY_NOTICES.txt", "licenses/TRADEMARKS.txt",
}
BUNDLE = re.compile(r"assets/index-[A-Za-z0-9_-]+\.(js|css)")
FORBIDDEN = re.compile(
    rb"sourceMappingURL\s*=|-----BEGIN [A-Z ]*PRIVATE KEY-----|GOCSPX-[A-Za-z0-9_-]+|ya29\.[A-Za-z0-9_-]+"
)
MAX_FILE_BYTES = 25 * 1024 * 1024


def verify(root):
    if not root.is_dir() or root.is_symlink():
        raise ValueError("Buat dist-alpha terlebih dahulu.")
    assets = {}
    for item in sorted(root.rglob("*")):
        name = item.relative_to(root).as_posix()
        if item.is_symlink():
            raise ValueError(f"Symlink tidak diizinkan: {name}")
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
        assets[name] = data

    if FIXED - assets.keys():
        raise ValueError(f"File wajib hilang: {sorted(FIXED - assets.keys())}")
    for name in FIXED - {"index.html", "404.html", "_headers"}:
        if assets[name] != (REPO / "public" / name).read_bytes():
            raise ValueError(f"Aset atau lisensi berbeda dari sumber: {name}")
    for name in {"_headers", "404.html"}:
        if assets[name] != (REPO / "alpha" / name).read_bytes():
            raise ValueError(f"Respons statis berbeda dari konfigurasi: {name}")

    emitted = {}
    for suffix in ("js", "css"):
        matches = [name for name in assets if BUNDLE.fullmatch(name) and name.endswith("." + suffix)]
        if len(matches) != 1:
            raise ValueError(f"Harus ada satu bundle {suffix} dalam artefak.")
        emitted[suffix] = "/" + matches[0]

    template = (REPO / "alpha/index.html").read_text(encoding="utf-8")
    expected = template.replace(
        '    <script type="module" src="/entry.ts"></script>\n', ""
    ).replace(
        "  </head>",
        f'    <script type="module" crossorigin src="{emitted["js"]}"></script>\n'
        f'    <link rel="stylesheet" crossorigin href="{emitted["css"]}">\n'
        "  </head>",
    )
    if assets["index.html"] != expected.encode():
        raise ValueError("Entry hanya boleh berasal dari template dengan dua bundle lokal hasil build.")
    return assets


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def package(root, destination):
    root = root.absolute()
    output = destination.resolve()
    if output == root.resolve() or root.resolve() in output.parents:
        raise ValueError("Simpan paket di luar dist-alpha.")

    assets = verify(root)
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output) as staging:
        stage = Path(staging)
        archive = stage / f"{ARCHIVE_NAME}.zip"
        manifest = stage / f"{ARCHIVE_NAME}.manifest.txt"
        checksum = stage / f"{ARCHIVE_NAME}.sha256"

        with ZipFile(archive, "w") as zipped:
            for name, data in sorted(assets.items()):
                entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                zipped.writestr(entry, data)
        manifest.write_bytes(("SHA-256" + " " * 58 + "Bytes  Path\n" + "".join(
            f"{sha256(data)}  {len(data):>7}  {name}\n" for name, data in sorted(assets.items())
        )).encode())
        digest = f"{sha256(archive.read_bytes())}  {archive.name}\n"
        checksum.write_bytes(digest.encode())
        for file in (archive, manifest, checksum):
            file.replace(output / file.name)
    return digest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--dist", type=Path, default=STAGED)
    args = parser.parse_args()
    try:
        print(package(args.dist, args.output), end="")
    except ValueError as error:
        raise SystemExit(str(error)) from error
