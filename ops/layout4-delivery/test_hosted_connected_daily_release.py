from pathlib import Path
import os
import unittest
from unittest.mock import Mock, patch

import hosted_connected_daily as gate
import hosted_daily_history as history


class HostedConnectedDailyTests(unittest.TestCase):
    def test_update_manifest_mismatch_stops_before_provider(self):
        with (patch.object(gate.hosted, "manifest", return_value={"index.html": "fixture"}),
              patch.object(gate.common, "pages_credentials") as credentials):
            with self.assertRaisesRegex(gate.common.GateError, "manifest statis"):
                gate.main("daily-update", Path("fixture"), "different")
            credentials.assert_not_called()

    def test_gate_requires_current_main_and_a_gate_only_descendant(self):
        candidate, gate_commit = "b" * 40, "a" * 40
        main_sha = {"object": {"sha": gate_commit}}
        comparison = {"status": "ahead", "merge_base_commit": {"sha": candidate}, "files": [
            {"filename": "ops/layout4-delivery/hosted_daily_history.py"},
            {"filename": ".github/workflows/gt2-hosted-connected.yml"},
        ]}
        with patch.object(gate.common, "github", side_effect=[main_sha, comparison]):
            gate.verify_lineage("fixture", candidate, gate_commit)
        for changed in (
            {"filename": "src/App.tsx"},
            {"filename": "ops/layout4-delivery/moved.ts", "previous_filename": "src/App.tsx"},
        ):
            with (self.subTest(changed=changed),
                  patch.object(gate.common, "github", side_effect=[main_sha, comparison | {"files": [changed]}])):
                with self.assertRaisesRegex(gate.common.GateError, "perubahan aplikasi"):
                    gate.verify_lineage("fixture", candidate, gate_commit)
        with patch.object(gate.common, "github", return_value={"object": {"sha": candidate}}):
            with self.assertRaisesRegex(gate.common.GateError, "berbeda dari dispatch"):
                gate.verify_lineage("fixture", candidate, gate_commit)

    def test_reuse_requires_a_verified_run_of_the_exact_candidate(self):
        candidate = "b" * 40
        run = {"head_sha": candidate, "head_branch": "main", "event": "workflow_dispatch",
               "path": ".github/workflows/" + gate.hosted.WORKFLOW, "status": "completed", "run_attempt": 1}
        verified = {"total_count": 1, "jobs": [{"name": "verify", "conclusion": "success"}]}
        with patch.object(gate.common, "github", side_effect=[run, verified]):
            gate.verify_artifact_source("fixture", candidate, "101")
        with patch.object(gate.common, "github", return_value=run | {"head_sha": "a" * 40}):
            with self.assertRaisesRegex(gate.common.GateError, "bukan run kandidat"):
                gate.verify_artifact_source("fixture", candidate, "101")
        with patch.object(gate.common, "github", side_effect=[
            run, {"total_count": 1, "jobs": [{"name": "verify", "conclusion": "failure"}]},
        ]):
            with self.assertRaisesRegex(gate.common.GateError, "Build artefak kandidat"):
                gate.verify_artifact_source("fixture", candidate, "101")

    def test_predecessors_verify_current_origin_and_retained_immutable_artifacts(self):
        service = Mock()
        active = {"id": gate.ACTIVE, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.ACTIVE_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.ACTIVE_RUN,
        }}}
        reconnect = {"id": gate.RECONNECT_PREDECESSOR, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.RECONNECT_PREDECESSOR_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.RECONNECT_PREDECESSOR_RUN,
        }}}
        performance = {"id": gate.PERFORMANCE_PREDECESSOR, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.PERFORMANCE_PREDECESSOR_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.PERFORMANCE_PREDECESSOR_RUN,
        }}}
        spacing = {"id": gate.SPACING_PREDECESSOR, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.SPACING_PREDECESSOR_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.SPACING_PREDECESSOR_RUN,
        }}}
        refinement = {"id": gate.PRODUCT_REFINEMENT, "deployment_trigger": {"metadata": {
            "branch": "main", "commit_hash": gate.PRODUCT_REFINEMENT_COMMIT,
            "commit_message": "GT2 Hosted Connected v1.0 " + gate.PRODUCT_REFINEMENT_RUN,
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
            gate.verify_predecessors(service, [rollback, early_access, diagnostic, refinement, spacing, performance, reconnect, active], canonical=True)
            self.assertEqual(verify.call_args_list[0].args, (service, (gate.hosted.HOST, immutable), gate.ACTIVE_ENTRIES))
            self.assertEqual(verify.call_args_list[1].args, (service, (immutable,), gate.RECONNECT_PREDECESSOR_ENTRIES))
            self.assertEqual(verify.call_args_list[2].args, (service, (immutable,), gate.PERFORMANCE_PREDECESSOR_ENTRIES))
            self.assertEqual(verify.call_args_list[3].args, (service, (immutable,), gate.SPACING_PREDECESSOR_ENTRIES))
            self.assertEqual(verify.call_args_list[4].args, (service, (immutable,), gate.PRODUCT_REFINEMENT_ENTRIES))
            self.assertEqual(verify.call_args_list[5].args, (service, (immutable,), gate.DIAGNOSTIC_ENTRIES))
            self.assertEqual(verify.call_args_list[6].args, (service, (immutable,), gate.EARLY_ACCESS_ENTRIES))
            self.assertEqual(verify.call_args_list[7].args, (service, (immutable,), gate.PREVIOUS_ENTRIES))
            with self.assertRaisesRegex(gate.common.GateError, "Deployment acuan tidak tersedia"):
                gate.verify_predecessors(service, [rollback], canonical=True)
            active["deployment_trigger"]["metadata"]["commit_hash"] = "a" * 40
            with self.assertRaisesRegex(gate.common.GateError, "Metadata deployment acuan"):
                gate.verify_predecessors(service, [rollback, early_access, diagnostic, refinement, spacing, performance, reconnect, active], canonical=True)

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
        self.assertIn(gate.PERFORMANCE_PREDECESSOR, inventory.call_args.args[2])
        self.assertIn(gate.RECONNECT_PREDECESSOR, inventory.call_args.args[2])
        self.assertIn(gate.ACTIVE, inventory.call_args.args[2])
        self.assertIn(gate.SPACING_PREDECESSOR, inventory.call_args.args[2])
        self.assertIn(gate.EARLY_ACCESS, inventory.call_args.args[2])
        self.assertIn(gate.DIAGNOSTIC_RELEASE, inventory.call_args.args[2])
        self.assertEqual(inventory.call_args.args[2], gate.EXPECTED | {"new"})

    def check_history(self, conclusion=None, *, previous=None, job_id=110, job_conclusion="failure", expected=None):
        candidate, workflow_sha = "b" * 40, "c" * 40
        title = history.RUN_PREFIX + candidate
        previous = previous or {"id": 100, "head_sha": "a" * 40, "display_title": title}
        current = {"id": 101, "head_sha": workflow_sha, "display_title": title, "run_attempt": 1}
        runs = {"total_count": 2, "workflow_runs": [previous, current]}
        steps = [] if conclusion is None else [
            {"name": history.UPLOAD_STEP, "conclusion": conclusion, "status": "completed"},
        ]
        jobs = {"total_count": 1, "jobs": [
            {"id": job_id, "name": history.JOB, "conclusion": job_conclusion, "steps": steps},
        ]}
        with patch.object(history.common, "github", side_effect=[runs, jobs]) as github:
            if expected:
                with self.assertRaisesRegex(gate.common.GateError, expected):
                    history.once("fixture", candidate, workflow_sha, "101")
            else:
                history.once("fixture", candidate, workflow_sha, "101")
        self.assertIn(f"/actions/runs/{previous['id']}/attempts/1/jobs?", github.call_args_list[1].args[1])

    def test_preupload_failure_with_skipped_upload_step_allows_retry(self):
        self.check_history("skipped")

    def test_successful_upload_blocks_retry_even_when_postflight_fails(self):
        self.check_history("success", expected="sudah berhasil diunggah")

    def test_ambiguous_upload_blocks_retry(self):
        for conclusion in ("failure", "cancelled", None):
            with self.subTest(conclusion=conclusion):
                self.check_history(conclusion, expected="belum pasti")

    def test_legacy_failure_requires_the_exact_audited_run_and_job(self):
        identifier, job_id = 48942444972, 150530470036
        candidate, workflow_sha = history.LEGACY_PREUPLOAD[identifier][0], "c" * 40
        runs = {"total_count": 2, "workflow_runs": [
            {"id": identifier, "head_sha": candidate},
            {"id": 101, "head_sha": workflow_sha, "display_title": history.RUN_PREFIX + candidate, "run_attempt": 1},
        ]}
        for actual_job in (job_id, job_id + 1):
            jobs = {"total_count": 1, "jobs": [{"id": actual_job, "name": history.JOB, "conclusion": "failure"}]}
            with patch.object(history.common, "github", side_effect=[runs, jobs]):
                if actual_job == job_id:
                    history.once("fixture", candidate, workflow_sha, "101")
                else:
                    with self.assertRaisesRegex(gate.common.GateError, "belum pasti"):
                        history.once("fixture", candidate, workflow_sha, "101")

    def test_canonical_access_app_recognizes_destination_and_excludes_wildcard_preview(self):
        host = gate.hosted.HOST
        self.assertTrue(gate.canonical_app({"destinations": [{"uri": "https://" + host + "/auth/*"}]}))
        self.assertFalse(gate.canonical_app({"domain": "*." + host}))
        self.assertFalse(gate.canonical_app({"domain": host + "/unrelated"}))
        self.assertEqual(gate.common.manifest_digest(gate.PREVIOUS_ENTRIES), gate.PREVIOUS_MANIFEST)
