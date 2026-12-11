from pathlib import Path
import os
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

    def test_gate_and_candidate_are_pinned_separately(self):
        gate_commit = "a" * 40
        for candidate, remote, message in (
            (gate_commit, gate_commit, "kandidat PR #118 berbeda"),
            (gate.CANDIDATE, "b" * 40, "Main berubah"),
        ):
            with (self.subTest(candidate=candidate, remote=remote),
                  patch.dict(os.environ, {"GT2_HOSTED_CANDIDATE": candidate, "GITHUB_TOKEN": "fixture"}),
                  patch.object(gate.hosted, "manifest", return_value={}),
                  patch.object(gate.common, "manifest_digest", return_value=gate.CANDIDATE_MANIFEST),
                  patch.object(gate.common, "dispatch_commit", return_value=gate_commit),
                  patch.object(gate.common, "github", return_value={"object": {"sha": remote}}),
                  patch.object(gate.common, "pages_credentials") as credentials):
                with self.assertRaisesRegex(gate.common.GateError, message):
                    gate.main("daily-update", Path("fixture"), gate.CANDIDATE_MANIFEST)
                credentials.assert_not_called()

    def test_previous_checks_pr116_metadata_and_both_origins(self):
        service = Mock()
        prior = {"id": gate.PREVIOUS, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": "c9a1a6b72591152b6acd2d73b2d7e0f2ced67c92",
            "commit_message": "GT2 Hosted Connected Drive Budget 48603457328",
        }}}
        immutable = "12345678." + gate.hosted.HOST
        with (patch.object(gate.hosted, "deployment_host", return_value=immutable),
              patch.object(gate.hosted, "verify_content") as verify):
            gate.previous(service, [prior], canonical=True)
            verify.assert_called_once_with(service, (gate.hosted.HOST, immutable), gate.PREVIOUS_ENTRIES)
            prior["deployment_trigger"]["metadata"]["commit_hash"] = "a" * 40
            with self.assertRaisesRegex(gate.common.GateError, "Metadata rollback PR #116"):
                gate.previous(service, [prior], canonical=True)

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
        self.assertIn("3ecb0676-8e19-4e92-a11d-bf0152e0e697", inventory.call_args.args[2])
        self.assertIn(gate.PREVIOUS, inventory.call_args.args[2])
        self.assertEqual(inventory.call_args.args[2], gate.EXPECTED | {"new"})

    def test_canonical_access_app_recognizes_destination_and_excludes_wildcard_preview(self):
        host = gate.hosted.HOST
        self.assertTrue(gate.canonical_app({"destinations": [{"uri": "https://" + host + "/auth/*"}]}))
        self.assertFalse(gate.canonical_app({"domain": "*." + host}))
        self.assertFalse(gate.canonical_app({"domain": host + "/unrelated"}))
        self.assertEqual(gate.common.manifest_digest(gate.PREVIOUS_ENTRIES), gate.PREVIOUS_MANIFEST)
