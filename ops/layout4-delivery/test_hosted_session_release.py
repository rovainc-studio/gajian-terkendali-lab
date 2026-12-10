from pathlib import Path
import unittest
from unittest.mock import Mock, patch

import hosted_session_release as gate


class HostedSessionReleaseTests(unittest.TestCase):
    def test_production_uses_cloudflare_plain_text_type(self):
        production = {"env_vars": {"GT2_ACCESS_AUD": {"type": "plain_text"}}}
        self.assertTrue(gate.bindings({"deployment_configs": {"production": production}})["Access audience"])
        self.assertFalse(gate.bindings({"deployment_configs": {"preview": production}})["Access audience"])

    def test_rollback_matches_existing_manifest(self):
        self.assertEqual(gate.common.manifest_digest(gate.PREVIOUS_ENTRIES), gate.hosted.UPDATE_MANIFEST)
        target = Mock()
        target.deployments.return_value = [{"id": gate.PREVIOUS}]
        target.production.return_value = {"id": gate.PREVIOUS}
        with self.assertRaisesRegex(gate.common.GateError, "Inventaris"):
            gate.inventory(target, gate.PREVIOUS, gate.RETAINED)

    def test_manifest_mismatch_stops_before_credentials(self):
        with (patch.object(gate.artifact, "manifest", return_value={"index.html": "test"}),
              patch.object(gate.common, "pages_credentials") as credentials):
            with self.assertRaisesRegex(gate.common.GateError, "manifest kandidat"):
                gate.main("session-update", Path("fixture"), "not-the-reviewed-digest")
            credentials.assert_not_called()

    def test_postflight_rejects_failed_worker_probe(self):
        deployment = {"id": "fixture"}
        service = Mock(auth={})
        entries = {"404.html": gate.common.hash_bytes(b"missing")}
        with (patch.object(gate.hosted, "deployment_host", return_value="12345678." + gate.hosted.HOST),
              patch.object(gate.hosted, "verify_content"), patch.object(gate, "verify_auth_access"),
              patch.object(gate, "inventory") as inventory,
              patch.object(gate.common, "request", side_effect=[(404, {}, b"missing")] * 4 + [(503, {}, b"error")])):
            with self.assertRaisesRegex(gate.common.GateError, "Worker belum membuktikan"):
                gate.postflight(service, deployment, entries)
            inventory.assert_not_called()
