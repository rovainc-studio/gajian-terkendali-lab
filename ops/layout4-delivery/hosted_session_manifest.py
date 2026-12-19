"""Validate an opt-in Hosted Session package without enabling the static release workflow."""

import json
from pathlib import Path
import sys

import hosted_connected_release as hosted
import release as common

HEADERS_PATH = common.ROOT / "../../engineering/hosted-auth/_headers"


def manifest(directory):
    common.require(directory.is_dir() and not directory.is_symlink(), "Direktori artefak sesi tidak sah.")
    paths = list(directory.rglob("*"))
    common.require(all(not item.is_symlink() for item in paths), "Artefak sesi memuat symlink.")
    common.require({item.relative_to(directory).as_posix() for item in paths if item.is_dir()} == {"assets", "licenses"},
                   "Direktori artefak sesi tidak sah.")
    files = {item.relative_to(directory).as_posix(): item for item in paths if item.is_file()}
    fixed = {"404.html", "_headers", "index.html", "_routes.json", "_worker.js", "licenses/THIRD-PARTY.txt"}
    assets = files.keys() - fixed - hosted.branded_icons(files)
    common.require(fixed <= files.keys() and len(assets) == 4 and all(common.matches(hosted.ASSET, name) for name in assets) and
                   all(sum(name.startswith(f"assets/{prefix}-") and name.endswith(f".{ext}") for name in assets) == 1
                       for prefix in ("index", "hosted-app") for ext in ("css", "js")), "Isi artefak sesi tidak sah.")
    common.require(all(item.stat().st_size <= 1_000_000 for item in files.values()), "Berkas artefak sesi terlalu besar.")
    content = {name: item.read_bytes() for name, item in files.items()}
    common.require(content["_headers"] == HEADERS_PATH.read_bytes(),
                   "Header sesi berbeda dari konfigurasi yang direview.")
    common.require(json.loads(content["_routes.json"]) == {"version": 1, "include": ["/auth/*"], "exclude": []},
                   "Worker hanya boleh menangani rute autentikasi.")
    worker = content["_worker.js"]
    common.require(all(marker in worker for marker in (b"GT2_AUTH_DB", b"GT2_ACCESS_AUD", b"oauth2.googleapis.com/token",
                                                      b"drive/v3/about", b"gt2_auth_sessions")) and
                   all(marker not in worker for marker in (b"sheets.googleapis.com", b"CLOUDFLARE_API_TOKEN", b"sourceMappingURL")),
                   "Worker sesi tidak sesuai batas autentikasi.")
    bundle = b"".join(content[name] for name in assets if name.endswith(".js"))
    common.require(b"/auth/" in bundle and hosted.ORIGIN.encode() in bundle and
                   all(marker not in bundle for marker in (b"accounts.google.com/gsi/client", b"GT2_GOOGLE_CLIENT_SECRET",
                                                          b"GT2_AUTH_KEY", b"sourceMappingURL", b"_layout4_connected/")),
                   "Bundle browser sesi tidak sesuai batas autentikasi.")
    return {name: common.hash_bytes(value) for name, value in content.items()}


if __name__ == "__main__":
    try:
        print(common.manifest_digest(manifest(Path(sys.argv[1]))))
    except (OSError, ValueError, KeyError, IndexError, TypeError, common.GateError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Artefak sesi tidak sah.", file=sys.stderr)
        sys.exit(1)
