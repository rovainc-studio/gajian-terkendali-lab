from pathlib import Path
import unittest
from unittest.mock import Mock, patch

import hosted_connected_daily as gate


class HostedConnectedDailyTests(unittest.TestCase):
    def test_update_manifest_mismatch_stops_before_provider(self):
        with (patch.object(gate.hosted, "manifest", return_value={"index.html": "fixture"}),
              patch.object(gate.common, "pages_credentials") as credentials):
            with self.assertRaisesRegex(gate.common.GateError, "manifest statis"):
                gate.main("daily-update", Path("fixture"), "different")
            credentials.assert_not_called()

    def test_release_retains_verified_rollback_and_preexisting_failed_candidate(self):
        service = Mock(auth={})
        entries = {"404.html": gate.common.hash_bytes(b"missing")}
        deployment = {"id": "new"}
        with (patch.object(gate.hosted, "deployment_host", return_value="12345678." + gate.hosted.HOST),
              patch.object(gate.hosted, "verify_content"), patch.object(gate.hosted, "check_legacy"),
              patch.object(gate.session, "verify_auth_access"), patch.object(gate, "previous") as previous,
              patch.object(gate.session, "inventory", return_value=[]) as inventory,
              patch.object(gate.common, "request", return_value=(404, {}, b"missing"))):
            gate.postflight(service, deployment, entries)
        previous.assert_called_once_with(service, [], canonical=False)
        self.assertIn(gate.session.PREVIOUS, inventory.call_args.args[2])
        self.assertIn(gate.PREVIOUS, inventory.call_args.args[2])
        self.assertEqual(inventory.call_args.args[2], gate.EXPECTED | {"new"})

    def test_canonical_access_app_recognizes_destination_and_excludes_wildcard_preview(self):
        host = gate.hosted.HOST
        self.assertTrue(gate.canonical_app({"destinations": [{"uri": "https://" + host + "/auth/*"}]}))
        self.assertFalse(gate.canonical_app({"domain": "*." + host}))
        self.assertFalse(gate.canonical_app({"domain": host + "/unrelated"}))
        self.assertEqual(gate.common.manifest_digest(gate.PREVIOUS_ENTRIES), gate.PREVIOUS_MANIFEST)
