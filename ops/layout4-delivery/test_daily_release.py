from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, call, patch

import daily_release as daily
import release as common


NOW = datetime(2026, 12, 3, 12, tzinfo=timezone.utc)
COMMIT, HEAD, BASE = "a" * 40, "b" * 40, "c" * 40
NEW_ID = "11111111-2222-3333-4444-555555555555"
WITHDRAW_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"


def preview(deployment, message, status="success", active=True):
    return {"id": deployment, "environment": "preview", "url": f"https://{deployment[:8]}.{common.HOST}",
            "aliases": [daily.ALIAS] if active else [], "latest_stage": {"name": "deploy", "status": status},
            "deployment_trigger": {"metadata": {"branch": daily.BRANCH, "commit_hash": COMMIT, "commit_message": message}}}


def owner(number, body):
    return {"id": number, "user": {"login": "Rovainc", "id": daily.OWNER_ID}, "body": body,
            "updated_at": NOW.isoformat()}


class DailyRelease(unittest.TestCase):
    def gate(self):
        return {"project": common.PROJECT, "branch": daily.BRANCH, "commit": COMMIT, "accessTeam": common.ACCESS_TEAM,
                "stableDeployment": daily.STABLE, "stableAsset": "assets/index-stable.js",
                "protectedPreviewDeployment": daily.EXISTING_PREVIEW, "protectedPreview": daily.EXISTING_HOST,
                "previousDailyDeployment": "none", "freePlan": True, "githubUsageBlocked": True,
                "wildcardPreviewAccess": True, "freeRemaining": 2, "reviewedHead": HEAD, "reviewedBase": BASE,
                "candidate": "d" * 64, "withdrawal": "e" * 64, "reviewPr": 57, "reviewComment": 100,
                "quotaEvidence": 2, "quotaObservedAt": (NOW - timedelta(minutes=10)).isoformat(),
                "expiresAt": (NOW + timedelta(hours=1)).isoformat(),
                "pagesTokenValidUntil": (NOW + timedelta(hours=2)).isoformat(),
                "accessTokenValidUntil": (NOW + timedelta(hours=3)).isoformat()}

    def load(self, gate, quota=None):
        evidence = owner(1, f"{daily.HEADER}\n\n```json\n{json.dumps(gate)}\n```")
        quota = quota or owner(2, "Dummy fixture https://github.com/user-attachments/assets/provider-evidence")
        with (patch.dict(daily.os.environ, GT2_RELEASE_EVIDENCE="1"), patch.object(daily, "now", return_value=NOW),
              patch.object(common, "github", return_value=[evidence, quota])):
            return daily.load_gate("github-fixture", COMMIT)

    def test_requires_fresh_owner_gate_and_two_verified_uploads(self):
        self.assertEqual(self.load(self.gate()), self.gate())
        for changes in ({"branch": common.BRANCH}, {"previousDailyDeployment": True}, {"freeRemaining": True},
                        {"freeRemaining": 1}, {"githubUsageBlocked": False}, {"wildcardPreviewAccess": False},
                        {"protectedPreviewDeployment": NEW_ID},
                        {"quotaObservedAt": (NOW - timedelta(days=2)).isoformat()},
                        {"expiresAt": (NOW + timedelta(minutes=4)).isoformat()},
                        {"accessTokenValidUntil": NOW.isoformat()}):
            with self.subTest(changes=changes), self.assertRaises(daily.GateError):
                self.load(self.gate() | changes)
        without_attachment = owner(2, "Evidence unavailable")
        with self.assertRaisesRegex(daily.GateError, "Lampiran"):
            self.load(self.gate(), without_attachment)
        fake_owner = owner(2, "https://github.com/user-attachments/assets/provider-evidence")
        fake_owner["user"]["id"] = 999
        with self.assertRaisesRegex(daily.GateError, "owner"):
            self.load(self.gate(), fake_owner)

    def test_manifest_admits_only_expected_static_files(self):
        with TemporaryDirectory() as work:
            root = Path(work)
            candidate = root / "candidate"
            (candidate / "assets").mkdir(parents=True)
            (candidate / "licenses").mkdir()
            for name, text in (("index.html", '<script src="/assets/index-app.js"></script><link href="/assets/index-app.css">'),
                               ("404.html", "<h1>Dummy</h1>"), ("assets/index-app.js", "void 0"),
                               ("assets/index-app.css", "body {}"), (daily.LICENSE, "license")):
                (candidate / name).write_text(text)
            shutil.copyfile(common.ROOT / "../../layout4-review/public/_headers", candidate / "_headers")
            daily.prepare(candidate, root / "withdrawal")
            self.assertEqual(set(common.manifest(root / "withdrawal", withdrawal=True)), {"index.html", "404.html", "_headers"})
            for marker in ("indexedDB", "localhost", "fetch(", "googleapis.com", "sourceMappingURL"):
                (candidate / "assets/index-app.js").write_text(marker)
                with self.subTest(marker=marker), self.assertRaisesRegex(daily.GateError, "Bundle"):
                    daily.candidate_manifest(candidate)
            (candidate / "assets/index-app.js").write_text("void 0")
            (candidate / "assets/index-app.js.map").write_text("{}")
            with self.assertRaisesRegex(daily.GateError, "daftar izin"):
                daily.candidate_manifest(candidate)

    def test_anonymous_asset_and_credentials_never_leave_scope(self):
        private_headers = {"Location": f"https://{common.ACCESS_TEAM}/cdn-cgi/access/login/daily"}
        with patch.object(common, "request", return_value=(302, private_headers, b"")) as request:
            daily.private(daily.ALIAS, "/assets/index-test.js")
            request.assert_called_once_with(f"https://{daily.ALIAS}/assets/index-test.js", None)
            for host, route in (("public.example", "/"), (daily.ALIAS, "//public.example"), (daily.ALIAS, "/functions")):
                with self.assertRaises(daily.GateError):
                    daily.get(host, route, {"service": "dummy"})
        with patch.object(daily, "get", return_value=(200, {}, b"oops")):
            with self.assertRaisesRegex(daily.GateError, "Access"):
                daily.private(daily.ALIAS, "/assets/index-test.js")

    def test_release_credentials_active_and_not_expiring(self):
        service = daily.Target("account", "token", {})
        for status, attributes in ((200, {"status": "active", "expires_on": (NOW + timedelta(hours=1)).isoformat()}),
                                   (200, {"status": "active", "expires_on": NOW.isoformat()}),
                                   (401, {"status": "disabled"})):
            response = (status, {}, json.dumps({"success": status == 200, "result": attributes}).encode())
            with patch.object(common, "request", return_value=response), patch.object(daily, "now", return_value=NOW):
                if status == 200 and attributes["expires_on"] != NOW.isoformat():
                    service.credentials()
                else:
                    with self.assertRaises(daily.GateError):
                        service.credentials()

    def test_preflight_is_read_only_and_protects_existing_alias(self):
        service = daily.Target("account", "token", {})
        old = {"id": daily.EXISTING_PREVIEW, "environment": "preview", "url": f"https://{daily.EXISTING_HOST}",
               "aliases": [common.ALIAS], "latest_stage": {"status": "success"}}
        with (patch.object(service, "stable"), patch.object(service, "previews", return_value=[old]),
              patch.object(daily, "old_preview"), patch.object(daily, "private") as access,
              patch.object(subprocess, "run") as upload):
            service.preflight("assets/index-test.js", {"assets/index-daily.js": "h"}, self.gate())
            self.assertIn(call(daily.ALIAS, "/assets/index-daily.js"), access.call_args_list)
            upload.assert_not_called()
            old["aliases"] = []
            with self.assertRaisesRegex(daily.GateError, "Alias preview"):
                service.preflight("assets/index-test.js", {}, self.gate())

    def test_github_attempt_is_not_reusable(self):
        response = {"total_count": 2, "workflow_runs": [{"id": 1}, {"id": 2}]}
        with patch.object(common, "github", side_effect=[response, {"total_count": 1, "jobs": [
            {"name": daily.JOB, "conclusion": "failure"}]}]):
            with self.assertRaisesRegex(daily.GateError, "percobaan publish"):
                daily.once("fixture", COMMIT, "2")
        with patch.object(common, "github", side_effect=[response, {"total_count": 1, "jobs": [
            {"name": daily.JOB, "conclusion": "skipped"}]}]):
            daily.once("fixture", COMMIT, "2")

    def test_ambiguous_wrangler_result_only_observes_same_upload(self):
        service = daily.Target("account", "token", {})
        candidate = preview(NEW_ID, "message")
        with (patch.object(service, "previews", return_value=[candidate]), patch.object(service, "reference"),
              patch.object(subprocess, "run", side_effect=subprocess.TimeoutExpired("wrangler", 100)) as process):
            self.assertEqual(service.upload(Path("/candidate"), set(), COMMIT, "message"), candidate)
            process.assert_called_once()
            args = process.call_args.args[0]
            self.assertEqual(args[args.index("--project-name") + 1], common.PROJECT)
            self.assertEqual(args[args.index("--branch") + 1], daily.BRANCH)
        candidate["latest_stage"]["status"] = "failure"
        candidate["aliases"] = []
        with patch.object(service, "previews", return_value=[candidate]), patch.object(service, "reference"):
            with self.assertRaisesRegex(daily.GateError, "sebelum alias"):
                service.observe(set(), COMMIT, "message")

    def run_publish(self, *, failed_verify=False, alias_moved=False, bad_hash=False):
        gate = self.gate()
        gate.update(candidate=common.manifest_digest({}), withdrawal=common.manifest_digest({}))
        if bad_hash:
            gate["candidate"] = "e" * 64
        candidate = preview(NEW_ID, "GT2 Hosted Daily 5")
        withdrawal = preview(WITHDRAW_ID, "GT2 Hosted Daily withdrawal 5")
        service = Mock(auth={})
        service.preflight.return_value = []
        service.previews.return_value = [withdrawal if alias_moved else candidate]
        service.upload.side_effect = [candidate, withdrawal]
        service.pages.side_effect = [preview(NEW_ID, "GT2 Hosted Daily 5", active=False), {}, None]
        verify = [daily.GateError("hash differs"), None, None] if failed_verify else [None, None]
        with (patch.dict(daily.os.environ, GITHUB_TOKEN="test", GITHUB_RUN_ID="5", GITHUB_RUN_ATTEMPT="1"),
              patch.object(daily, "now", return_value=NOW), patch.object(common, "dispatch_commit", return_value=COMMIT),
              patch.object(daily, "load_gate", return_value=gate), patch.object(daily, "candidate_manifest", return_value={}),
              patch.object(common, "manifest", return_value={}), patch.object(daily, "check_review"),
              patch.object(common, "github", return_value={"object": {"sha": COMMIT}}), patch.object(daily, "once"),
              patch.object(daily, "target", return_value=service), patch.object(daily, "verify_files", side_effect=verify)):
            if bad_hash:
                with self.assertRaisesRegex(daily.GateError, "Hash kandidat"):
                    daily.publish(Path("/candidate"), Path("/withdrawal"))
            elif failed_verify:
                with self.assertRaisesRegex(daily.GateError, "belum dapat dipastikan" if alias_moved else "telah dihapus"):
                    daily.publish(Path("/candidate"), Path("/withdrawal"))
            else:
                daily.publish(Path("/candidate"), Path("/withdrawal"))
        return service

    def test_publish_observes_then_revalidates_without_withdrawal(self):
        service = self.run_publish()
        service.upload.assert_called_once()
        service.pages.assert_not_called()

    def test_publish_bad_hash_never_calls_cloudflare(self):
        service = self.run_publish(bad_hash=True)
        self.assertEqual(service.mock_calls, [])

    def test_failed_verification_withdraws_once_and_deletes_only_failed_daily(self):
        service = self.run_publish(failed_verify=True)
        self.assertEqual(service.upload.call_count, 2)
        self.assertIn(call(f"/deployments/{NEW_ID}?force=false", "DELETE"), service.pages.call_args_list)
        self.assertTrue(all(daily.EXISTING_PREVIEW not in invocation.args[0] for invocation in service.pages.call_args_list))

    def test_alias_race_does_not_mutate_again(self):
        service = self.run_publish(failed_verify=True, alias_moved=True)
        service.upload.assert_called_once()
        service.pages.assert_not_called()


if __name__ == "__main__":
    unittest.main()
