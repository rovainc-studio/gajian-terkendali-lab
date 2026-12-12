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

    def test_gate_requires_the_exact_candidate_on_current_main(self):
        gate_commit = "a" * 40
        for candidate, remote in (
            ("b" * 40, gate_commit),
            (gate_commit, "b" * 40),
        ):
            with (self.subTest(candidate=candidate, remote=remote),
                  patch.dict(os.environ, {"GT2_HOSTED_CANDIDATE": candidate, "GITHUB_TOKEN": "fixture"}),
                  patch.object(gate.hosted, "manifest", return_value={}),
                  patch.object(gate.common, "manifest_digest", return_value="a" * 64),
                  patch.object(gate.common, "dispatch_commit", return_value=gate_commit),
                  patch.object(gate.common, "github", return_value={"object": {"sha": remote}}),
                  patch.object(gate.common, "pages_credentials") as credentials):
                with self.assertRaisesRegex(gate.common.GateError, "Main atau SHA kandidat statis berbeda"):
                    gate.main("daily-update", Path("fixture"), "a" * 64)
                credentials.assert_not_called()

    def test_predecessors_verify_current_origin_and_retained_immutable_artifacts(self):
        service = Mock()
        active = {"id": gate.ACTIVE, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.ACTIVE_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.ACTIVE_RUN,
        }}}
        diagnostic = {"id": gate.DIAGNOSTIC_RELEASE, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.DIAGNOSTIC_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.DIAGNOSTIC_RUN,
        }}}
        early_access = {"id": gate.EARLY_ACCESS, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.EARLY_ACCESS_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.EARLY_ACCESS_RUN,
        }}}
        rollback = {"id": gate.PREVIOUS, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.PREVIOUS_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 48724847200",
        }}}
        immutable = "12345678." + gate.hosted.HOST
        with (patch.object(gate.hosted, "deployment_host", return_value=immutable),
              patch.object(gate.hosted, "verify_content") as verify):
            gate.verify_predecessors(service, [rollback, early_access, diagnostic, active], canonical=True)
            self.assertEqual(verify.call_args_list[0].args, (service, (gate.hosted.HOST, immutable), gate.ACTIVE_ENTRIES))
            self.assertEqual(verify.call_args_list[1].args, (service, (immutable,), gate.DIAGNOSTIC_ENTRIES))
            self.assertEqual(verify.call_args_list[2].args, (service, (immutable,), gate.EARLY_ACCESS_ENTRIES))
            self.assertEqual(verify.call_args_list[3].args, (service, (immutable,), gate.PREVIOUS_ENTRIES))
            with self.assertRaisesRegex(gate.common.GateError, "Deployment acuan tidak tersedia"):
                gate.verify_predecessors(service, [rollback], canonical=True)
            active["deployment_trigger"]["metadata"]["commit_hash"] = "a" * 40
            with self.assertRaisesRegex(gate.common.GateError, "Metadata deployment acuan"):
                gate.verify_predecessors(service, [rollback, early_access, diagnostic, active], canonical=True)

    def test_release_retains_verified_rollback_and_preexisting_failed_candidate(self):
        service = Mock(auth={})
        entries = {"404.html": gate.common.hash_bytes(b"missing")}
        deployment = {"id": "new"}
        with (patch.object(gate.hosted, "deployment_host", return_value="12345678." + gate.hosted.HOST),
              patch.object(gate.hosted, "verify_content"), patch.object(gate.hosted, "check_legacy"),
              patch.object(gate.session, "verify_auth_access"), patch.object(gate, "verify_predecessors") as previous,
              patch.object(gate.session, "inventory", return_value=[]) as inventory,
              patch.object(gate.common, "request", return_value=(404, {}, b"missing"))):
            gate.postflight(service, deployment, entries)
        previous.assert_called_once_with(service, [], canonical=False)
        self.assertIn(gate.session.PREVIOUS, inventory.call_args.args[2])
        self.assertIn("3ecb0676-8e19-4e92-a11d-bf0152e0e697", inventory.call_args.args[2])
        self.assertIn("2625c927-a4c1-447f-bda4-2d7bc003524b", inventory.call_args.args[2])
        self.assertIn("4dc3d3cf-d49e-4868-be63-5111f45b8108", inventory.call_args.args[2])
        self.assertIn("9217693d-b130-4170-91a9-5d3219a3b0d0", inventory.call_args.args[2])
        self.assertIn("1799a083-743e-45ea-a17a-ec13860be820", inventory.call_args.args[2])
        self.assertIn(gate.PREVIOUS, inventory.call_args.args[2])
        self.assertIn(gate.ACTIVE, inventory.call_args.args[2])
        self.assertIn(gate.EARLY_ACCESS, inventory.call_args.args[2])
        self.assertIn(gate.DIAGNOSTIC_RELEASE, inventory.call_args.args[2])
        self.assertEqual(inventory.call_args.args[2], gate.EXPECTED | {"new"})

    def test_attempt_guard_reads_first_attempt_for_exact_candidate(self):
        candidate = "b" * 40
        runs = {"total_count": 2, "workflow_runs": [{"id": 100}, {"id": 101}]}
        jobs = {"total_count": 1, "jobs": [{"name": gate.JOB, "conclusion": "failure"}]}
        with patch.object(gate.common, "github", side_effect=[runs, jobs]) as github:
            with self.assertRaisesRegex(gate.common.GateError, "sudah memiliki percobaan publish"):
                gate.daily.once("fixture", candidate, "101", workflow=gate.hosted.WORKFLOW,
                                job=gate.JOB, first_attempt=True)
        self.assertIn("head_sha=" + candidate, github.call_args_list[0].args[1])
        self.assertIn("/actions/runs/100/attempts/1/jobs?", github.call_args_list[1].args[1])
        with patch.object(gate.common, "github", return_value={"total_count": 1, "workflow_runs": [{"id": 101}]}):
            gate.daily.once("fixture", candidate, "101", workflow=gate.hosted.WORKFLOW,
                            job=gate.JOB, first_attempt=True)

    def test_canonical_access_app_recognizes_destination_and_excludes_wildcard_preview(self):
        host = gate.hosted.HOST
        self.assertTrue(gate.canonical_app({"destinations": [{"uri": "https://" + host + "/auth/*"}]}))
        self.assertFalse(gate.canonical_app({"domain": "*." + host}))
        self.assertFalse(gate.canonical_app({"domain": host + "/unrelated"}))
        self.assertEqual(gate.common.manifest_digest(gate.PREVIOUS_ENTRIES), gate.PREVIOUS_MANIFEST)
