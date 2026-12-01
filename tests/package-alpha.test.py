#!/usr/bin/env python3
"""Run against a freshly built dist-alpha using python3 tests/package-alpha.test.py."""

from pathlib import Path
import runpy
from shutil import copytree
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

repo = Path(__file__).resolve().parents[1]
packager = runpy.run_path(str(repo / "scripts/package-alpha.py"))
source = repo / "dist-alpha"


class PackageAlpha(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.artifact = copytree(source, self.root / "dist")

    def check_forbidden(self, message):
        with self.assertRaisesRegex(ValueError, message):
            packager["package"](self.artifact, self.root / "output")
        self.assertFalse((self.root / "output").exists())

    def test_same_bytes_and_manifest_twice(self):
        outputs = [self.root / x for x in ("a", "b")]
        for output in outputs:
            packager["package"](self.artifact, output)
        for suffix in (".zip", ".manifest.txt", ".sha256"):
            name = "gt2-connected-alpha" + suffix
            self.assertEqual((outputs[0] / name).read_bytes(), (outputs[1] / name).read_bytes())
        verified = packager["verify"](self.artifact)
        with ZipFile(outputs[0] / "gt2-connected-alpha.zip") as archive:
            self.assertIsNone(archive.testzip())
            self.assertEqual(archive.namelist(), sorted(verified))
            for name, original in verified.items():
                self.assertEqual(archive.read(name), original)

    def test_hidden_configuration_file_rejected(self):
        (self.artifact / ".env").write_text("TEST=synthetic")
        self.check_forbidden("File di luar allowlist")

    def test_mapped_source_reference_rejected(self):
        bundle = next((self.artifact / "assets").glob("*.js"))
        bundle.write_bytes(bundle.read_bytes() + b"\n//# sourceMappingURL=synthetic.map\n")
        self.check_forbidden("Marker kredensial atau sourcemap")

    def test_external_tag_rejected(self):
        entry = self.artifact / "index.html"
        entry.write_text(entry.read_text().replace("</head>", '<meta http-equiv="refresh" content="0; url=https://example.invalid"></head>'))
        self.check_forbidden("Entry hanya boleh berasal")

    def test_modified_headers_rejected(self):
        (self.artifact / "_headers").write_text("/*\n  Cache-Control: public\n")
        self.check_forbidden("Respons statis berbeda")

    def test_missing_license_rejected(self):
        (self.artifact / "licenses/OFL.txt").unlink()
        self.check_forbidden("File wajib hilang")

    def test_symlink_rejected(self):
        (self.artifact / "assets/debug.js").symlink_to(self.artifact / "index.html")
        self.check_forbidden("Symlink tidak diizinkan")


if __name__ == "__main__":
    unittest.main()
