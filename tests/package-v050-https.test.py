#!/usr/bin/env python3
"""Verify the real dist-v050-https artifact with python tests/package-v050-https.test.py."""

import hashlib
from pathlib import Path
import runpy
from shutil import copytree
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZIP_STORED, ZipFile

repo = Path(__file__).resolve().parents[1]
packager = runpy.run_path(str(repo / "scripts/package-v050-https.py"))
name = "gt2-connected-v0.5.0"


class PackageProtected(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.dist = copytree(repo / "dist-v050-https", self.root / "dist")
        self.output = self.root / "output"

    def reject(self, reason):
        with self.assertRaisesRegex(ValueError, reason):
            packager["package"](self.dist, self.output)
        self.assertFalse(self.output.exists())

    def test_exact_manifest_zip_checksum_and_uncompressed_entries(self):
        packager["package"](self.dist, self.output)
        archive = self.output / f"{name}.zip"
        checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
        self.assertEqual((self.output / f"{name}.sha256").read_text(), f"{checksum}  {name}.zip\n")
        rows = [line.split() for line in (self.output / f"{name}.manifest.txt").read_text().splitlines()[1:]]
        with ZipFile(archive) as packed:
            self.assertIsNone(packed.testzip())
            self.assertEqual(len(rows), 12)
            self.assertEqual([path for _, _, path in rows], packed.namelist())
            for digest, size, path in rows:
                content = packed.read(path)
                self.assertEqual(hashlib.sha256(content).hexdigest(), digest)
                self.assertEqual(len(content), int(size))
                self.assertEqual(packed.getinfo(path).compress_type, ZIP_STORED)
                self.assertEqual(packed.getinfo(path).date_time, (1980, 1, 1, 0, 0, 0))

    def test_windows_line_endings_match_linux_zip_and_manifests(self):
        packager["package"](self.dist, self.output)
        reference = {path.name: path.read_bytes() for path in self.output.iterdir()}
        for index, newline in enumerate((b"\r\n", b"\r\r\n")):
            with self.subTest(newline=newline):
                sources = self.root / f"sources-{index}"
                sources.mkdir()
                windows = copytree(self.dist, self.root / f"windows-{index}")
                originals = {**packager["STATIC"], "index.html": "alpha-v050/index.html"}
                for path, source in originals.items():
                    original = (repo / source).read_bytes()
                    staged = (self.dist / path).read_bytes()
                    if path in packager["TEXT"]:
                        def converted(data):
                            return packager["canonical_text"](data, path).replace(b"\n", newline)
                        original, staged = converted(original), converted(staged)
                    dest = sources / source
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(original)
                    (windows / path).write_bytes(staged)
                packager["package"](windows, self.root / f"zip-{index}", sources)
                self.assertEqual({path.name: path.read_bytes() for path in (self.root / f"zip-{index}").iterdir()}, reference)

    def test_js_and_css_remain_exact_and_changed_font_is_rejected(self):
        for suffix in ("js", "css"):
            file = next((self.dist / "assets").glob(f"index-*.{suffix}"))
            file.write_bytes(file.read_bytes() + b"\r\r\n")
        assets = packager["verify"](self.dist)
        for file in (self.dist / "assets").iterdir():
            if file.suffix in {".js", ".css", ".woff2"}:
                self.assertEqual(assets[f"assets/{file.name}"], file.read_bytes())
        font = self.dist / "assets/google-sans-flex.woff2"
        font.write_bytes(font.read_bytes() + b"\r\n")
        self.reject("berbeda dari sumber")

    def test_rejects_invalid_line_ending_and_extra_header_even_with_crlf(self):
        header = self.dist / "_headers"
        original = header.read_bytes()
        header.write_bytes(original + b"\r")
        self.reject("Akhir baris")
        header.write_bytes(original.replace(b"\n", b"\r\n") + b"  Cache-Control: public\r\n")
        self.reject("berbeda dari sumber")

    def test_rejects_external_tags_and_modified_404(self):
        entry = self.dist / "index.html"
        original = entry.read_bytes()
        entry.write_bytes(original.replace(b"</head>", b'<script src="https://example.invalid/x"></script></head>'))
        self.reject("sama dengan template")
        entry.write_bytes(original)
        notfound = self.dist / "404.html"
        notfound.write_bytes(notfound.read_bytes() + b"\n<!-- test -->\n")
        self.reject("berbeda dari sumber")

    def test_rejects_wrong_assets_and_layout(self):
        unexpected = self.dist / ".env"
        unexpected.write_text("SYNTHETIC=1")
        self.reject("di luar allowlist")
        unexpected.unlink()
        (self.dist / "licenses/OFL.txt").unlink()
        self.reject("File wajib hilang")

    def test_rejects_secret_and_sourcemap_markers(self):
        js = next((self.dist / "assets").glob("index-*.js"))
        original = js.read_bytes()
        for marker in (b"//# sourceMappingURL=example.map", b"// GOCSPX-synthetic-placeholder"):
            with self.subTest(marker=marker):
                js.write_bytes(original + b"\n" + marker)
                self.reject("Marker kredensial atau sourcemap")

    def test_rejects_link_and_output_under_source(self):
        with self.assertRaisesRegex(ValueError, "di luar"):
            packager["package"](self.dist, self.dist / "output")
        try:
            (self.dist / "assets/extra").symlink_to(self.dist / "index.html")
        except OSError:
            self.skipTest("symlink creation is unavailable on this host")
        self.reject("Symlink")


if __name__ == "__main__":
    unittest.main()
