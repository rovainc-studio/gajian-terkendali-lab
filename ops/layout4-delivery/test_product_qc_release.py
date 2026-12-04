import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import product_qc_release as qc


class ProductQCRelease(unittest.TestCase):
    def test_gate_rejects_replacement_manifest(self):
        with patch.object(qc.daily, "candidate_manifest", return_value={"index.html": "different"}):
            with self.assertRaisesRegex(qc.GateError, "berbeda dari PR #77"):
                qc.files(Path("candidate"))

    def test_direct_upload_uses_only_the_qc_target_and_artifact_commit(self):
        service = qc.Target("account", "token", {})
        with (patch.object(qc.daily.wrangler, "verify_cli"),
              patch.object(qc.daily.subprocess, "run") as invoke,
              patch.object(service, "observe", return_value={}) as observe,
              patch.dict(os.environ, {"PATH": "/usr/bin"})):
            service.upload(Path("/tmp/candidate"), {"known"}, qc.CANDIDATE, "GT2 Hosted Product QC 123")
        arguments = invoke.call_args.args[0]
        for flag, value in {"--branch": "product-qc-private", "--project-name": "gt2-native-alpha",
                            "--commit-hash": qc.CANDIDATE}.items():
            self.assertEqual(arguments[arguments.index(flag) + 1], value)
        self.assertNotIn("CF-Access-Client-Secret", invoke.call_args.kwargs["env"])
        invoke.assert_called_once()
        observe.assert_called_once()

    def test_existing_branch_or_alias_blocks_first_upload(self):
        service = qc.Target("account", "token", {})
        for deployment in (
            {"aliases": [f"https://{qc.ALIAS}"]},
            {"deployment_trigger": {"metadata": {"branch": qc.BRANCH}}},
        ):
            with self.subTest(deployment=deployment):
                with self.assertRaisesRegex(qc.GateError, "sudah terpakai"):
                    service.assert_empty([deployment])
        service.assert_empty([{"aliases": [qc.daily.ALIAS]}, {"aliases": [qc.common.HOST]}])

    def test_access_challenge_binds_host_and_covers_files(self):
        entries = {"assets/index-abc.js": "", "assets/index-abc.css": "", "licenses/THIRD-PARTY.txt": ""}
        location = f"https://{qc.common.ACCESS_TEAM}/cdn-cgi/access/login/{qc.ALIAS}"
        with patch.object(qc.daily, "get", return_value=(302, {"Location": location}, b"")) as get:
            qc.anonymous_preview(qc.ALIAS, entries)
        self.assertEqual({call.args[1] for call in get.call_args_list}, {
            "/", "/index.html", "/_headers", "/rute-verifikasi-gt2-tidak-ada",
            "/assets/index-abc.js", "/assets/index-abc.css", "/licenses/THIRD-PARTY.txt",
        })
        for status, redirect in ((200, ""), (403, ""), (302, location + "-wrong")):
            with self.subTest(status=status, redirect=redirect):
                with patch.object(qc.daily, "get", return_value=(status, {"Location": redirect}, b"")):
                    with self.assertRaisesRegex(qc.GateError, "Access belum terbukti"):
                        qc.anonymous_preview(qc.ALIAS, entries)

    def test_publish_requires_owner_scope_before_provider_access(self):
        with (TemporaryDirectory() as directory,
              patch.object(qc.common, "manifest", return_value={}),
              patch.object(qc, "approval", side_effect=qc.GateError("Otorisasi belum ada")),
              patch.object(qc, "live_preflight") as provider):
            with self.assertRaisesRegex(qc.GateError, "Otorisasi"):
                qc.publish("token", "workflow-sha", Path("candidate"), Path(directory), {})
        provider.assert_not_called()

    def test_attempt_guard_counts_other_workflow_commits(self):
        calls = []

        def get(_token, path):
            calls.append(path)
            if path.startswith("/actions/workflows/"):
                return {"total_count": 2, "workflow_runs": [{"id": 10}, {"id": 20}]}
            return {"total_count": 1, "jobs": [{"name": qc.JOB, "conclusion": "failure"}]}

        with patch.object(qc.common, "github", side_effect=get):
            with self.assertRaisesRegex(qc.GateError, "percobaan publish"):
                qc.daily.once("token", "workflow-sha", "20", workflow=qc.WORKFLOW, job=qc.JOB, all_commits=True)
        self.assertNotIn("head_sha", calls[0])
        self.assertIn(qc.WORKFLOW, calls[0])
        self.assertIn("/attempts/1/jobs", calls[1])


if __name__ == "__main__":
    unittest.main()
