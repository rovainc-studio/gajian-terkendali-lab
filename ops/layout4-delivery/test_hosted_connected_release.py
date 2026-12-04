from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import hosted_connected_release as gate


class HostedConnectedReleaseTests(unittest.TestCase):
    def test_manifest_allows_only_the_connected_bundle_and_pinned_headers(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "assets").mkdir()
            (root / "licenses").mkdir()
            files = {"404.html": b"404", "index.html": b"index",
                     "_headers": gate.HEADERS_PATH.read_bytes(), gate.daily.LICENSE: b"licenses",
                     "assets/index-a-b.js": b"app", "assets/index-c.css": b"css",
                     "assets/hosted-app-d.js": gate.ORIGIN.encode() + b" accounts.google.com/gsi/client",
                     "assets/hosted-app-e.css": b"css"}
            for name, data in files.items():
                (root / name).write_bytes(data)
            self.assertEqual(set(gate.manifest(root)), set(files))
            (root / "assets/index-a-b.js").write_bytes(b"localhost:5173")
            with self.assertRaisesRegex(gate.GateError, "profil Hosted Connected"):
                gate.manifest(root)

    def test_publish_requires_authorization_before_any_provider_call(self):
        digest = gate.common.manifest_digest({"index.html": "dummy"})
        with (patch.object(gate, "manifest", return_value={"index.html": "dummy"}),
              patch.object(gate.common, "dispatch_commit", return_value="a" * 40),
              patch.dict(gate.os.environ, {"GITHUB_TOKEN": "fixture"}),
              patch.object(gate, "authorize", side_effect=gate.GateError("scope mismatch")),
              patch.object(gate, "live") as provider):
            with self.assertRaisesRegex(gate.GateError, "scope mismatch"):
                gate.main("publish", Path("fixture"), digest)
            provider.assert_not_called()

    def test_existing_connected_alias_or_branch_blocks_first_release(self):
        for item in [
            {"aliases": [f"https://{gate.HOST}"]},
            {"deployment_trigger": {"metadata": {"branch": gate.BRANCH}}},
        ]:
            with self.assertRaisesRegex(gate.GateError, "pernah digunakan"):
                gate.unused([item])
