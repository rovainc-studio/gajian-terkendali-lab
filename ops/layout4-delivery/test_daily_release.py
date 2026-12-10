from datetime import datetime, timedelta, timezone
from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, call, patch

import daily_release as daily
import daily_wrangler as wrangler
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
    return {"id": number, "user": {"login": "Rovainc", "id": daily.OWNER_ID}, "body": body, "author_association": "OWNER",
            "created_at": NOW.isoformat(), "updated_at": NOW.isoformat()}


class DailyRelease(unittest.TestCase):
    def gate(self):
        return {"previousDailyDeployment": "none", "freePlanEvidence": daily.FREE_PLAN,
                "githubBudgetEvidence": daily.GITHUB_BUDGET, "reviewedHead": HEAD, "reviewedBase": BASE,
                "candidate": "d" * 64, "withdrawal": "e" * 64}

    def sources(self):
        return {
            daily.POLICY: owner(daily.POLICY, "Recurring release blocker. one candidate deployment POST; "
                                            "at most one reserved withdrawal POST. Record capacity as unknown."),
            daily.FREE_PLAN: owner(daily.FREE_PLAN, f"Workers Free Active, Zero Trust Free and {common.ACCESS_TEAM}."),
            daily.GITHUB_BUDGET: owner(daily.GITHUB_BUDGET, "GitHub Free $0/month and Usage blocked."),
        }

    def load(self, gate, *, sources=None, review_changes=None):
        review = owner(100, f"GT2 independent review: pass\n\n{daily.HEADER}\n\n```json\n{json.dumps(gate)}\n```")
        review.update(review_changes or {})
        sources = sources or self.sources()
        by_id = sources | {100: review}
        with (patch.dict(daily.os.environ, GT2_REVIEWED_PR="57", GT2_RELEASE_EVIDENCE="100"),
              patch.object(daily, "now", return_value=NOW),
              patch.object(daily, "issue_comment", side_effect=lambda _, issue, number: by_id[number]) as fixture):
            result = daily.load_gate("github-fixture")
            self.assertEqual(fixture.call_args_list[0], call("github-fixture", 57, 100))
            return result

    def test_standing_gate_uses_review_and_provider_plan_without_capacity_attestation(self):
        self.assertEqual(self.load(self.gate()), self.gate() | {
            "reviewPr": 57, "reviewComment": 100, "expiresAt": NOW + timedelta(hours=24),
        })
        for changes in ({"previousDailyDeployment": True}, {"freeRemaining": 2}, {"reviewedHead": "a"}):
            with self.subTest(changes=changes), self.assertRaises(daily.GateError):
                self.load(self.gate() | changes)
        for bad_review in ({"author_association": "NONE", "user": {"id": 999, "login": "external"}},
                           {"body": "independent review claimed only"},
                           {"created_at": (NOW - timedelta(days=1)).isoformat()}):
            with self.subTest(bad_review=bad_review), self.assertRaises(daily.GateError):
                self.load(self.gate(), review_changes=bad_review)

    def test_repository_integration_can_verify_exact_owner_without_association(self):
        for association in (None, "NONE"):
            self.assertEqual(self.load(self.gate(), review_changes={"author_association": association})["reviewPr"], 57)
        for user in ({"id": 999, "login": common.BOOTSTRAP_OWNER}, {"id": daily.OWNER_ID, "login": "not-owner"}):
            with self.assertRaisesRegex(daily.GateError, "tidak tepercaya"):
                self.load(self.gate(), review_changes={"author_association": None, "user": user})

    def test_standing_gate_requires_current_genuine_cost_sources(self):
        sources = self.sources()
        sources[daily.FREE_PLAN]["created_at"] = (NOW - timedelta(days=8)).isoformat()
        with self.assertRaisesRegex(daily.GateError, "kedaluwarsa"):
            self.load(self.gate(), sources=sources)
        sources = self.sources()
        sources[daily.GITHUB_BUDGET]["user"]["id"] = 999
        with self.assertRaisesRegex(daily.GateError, "owner"):
            self.load(self.gate(), sources=sources)
        sources = self.sources()
        sources[daily.POLICY]["body"] = "Revoked"
        with self.assertRaisesRegex(daily.GateError, "standing policy"):
            self.load(self.gate(), sources=sources)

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
            (candidate / "functions").mkdir()
            with self.assertRaisesRegex(daily.GateError, "direktori"):
                daily.candidate_manifest(candidate)
            (candidate / "functions").rmdir()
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

    def test_release_credentials_require_actual_expirations(self):
        service = daily.Target("account", "pages-token", {"CF-Access-Client-Id": "access-client"})
        expiry = NOW + timedelta(hours=1)
        result = {"status": "active", "expires_on": expiry.isoformat()}
        with patch.object(common, "request", return_value=(200, {}, json.dumps({"success": True, "result": result}).encode())):
            self.assertEqual(service.pages_expiry(), expiry)
        result.pop("expires_on")
        with patch.object(common, "request", return_value=(200, {}, json.dumps({"success": True, "result": result}).encode())):
            with self.assertRaisesRegex(daily.GateError, "kedaluwarsa token Pages"):
                service.pages_expiry()
        result = {"client_id": "access-client", "name": "GT2 GitHub Actions", "enabled": True, "expires_at": expiry.isoformat()}
        for overlap in (None, NOW - timedelta(minutes=1), NOW + timedelta(minutes=6)):
            if overlap is not None:
                result["previous_client_secret_expires_at"] = overlap.isoformat()
            response = (200, {}, json.dumps({"success": True, "result": [result]}).encode())
            with (patch.object(common, "request", return_value=response) as network,
                  patch.object(daily, "now", return_value=NOW)):
                if overlap is None:
                    with self.assertRaisesRegex(daily.GateError, "jendela secret Access"):
                        service.access_expiry()
                else:
                    self.assertEqual(service.access_expiry(), overlap if overlap > NOW else expiry)
                self.assertNotIn("access-client", network.call_args.args[0])
        with patch.object(common, "request", return_value=(403, {}, b"")):
            with self.assertRaisesRegex(daily.GateError, "Scope token Pages"):
                service.access_expiry()

    def test_access_metadata_can_match_filtered_token_on_second_page(self):
        service = daily.Target("account", "pages-token", {"CF-Access-Client-Id": "access-client"})
        expires = NOW + timedelta(hours=1)
        expected = {"client_id": "access-client", "name": "GT2 GitHub Actions", "enabled": True,
                    "expires_at": expires.isoformat(), "previous_client_secret_expires_at": NOW.isoformat()}
        unrelated = [{"client_id": f"fixture-{index}"} for index in range(10)]
        first_page = (200, {}, json.dumps({"success": True, "result": unrelated}).encode())
        second_page = (200, {}, json.dumps({"success": True, "result": [expected]}).encode())
        with (patch.object(common, "request", side_effect=[first_page, second_page]) as network,
              patch.object(daily, "now", return_value=NOW)):
            self.assertEqual(service.access_expiry(), expires)
        self.assertEqual([call.args[0].split("?")[1] for call in network.call_args_list], [
            "name=GT2+GitHub+Actions&per_page=10&page=1", "name=GT2+GitHub+Actions&per_page=10&page=2",
        ])

    def test_access_metadata_distinguishes_failure_without_disclosing_client_id(self):
        service = daily.Target("account", "pages-token", {"CF-Access-Client-Id": "access-client"})
        expected = {"client_id": "access-client", "name": "GT2 GitHub Actions"}
        for items, reason in (([], "tidak ditemukan"), ([expected, expected], "tidak unik"),
                              ([expected | {"enabled": False}], "dinonaktifkan"),
                              ([expected], "tidak menyertakan waktu kedaluwarsa")):
            response = (200, {}, json.dumps({"success": True, "result": items}).encode())
            with self.subTest(reason=reason), patch.object(common, "request", return_value=response):
                with self.assertRaisesRegex(daily.GateError, reason) as failure:
                    service.access_expiry()
                self.assertNotIn("access-client", str(failure.exception))

    def test_access_metadata_falls_back_to_exact_client_match_without_the_api_name_filter(self):
        service = daily.Target("account", "pages-token", {"CF-Access-Client-Id": "access-client"})
        expires = NOW + timedelta(hours=1)
        expected = {"client_id": "access-client", "name": "GT2 GitHub Actions", "enabled": True,
                    "expires_at": expires.isoformat(), "previous_client_secret_expires_at": NOW.isoformat()}
        empty_result = (200, {}, b'{"success": true, "result": []}')
        for name in ("GT2 GitHub Actions", "unrelated"):
            result = [expected | {"client_id": "different"}, expected | {"name": name}]
            inventory = (200, {}, json.dumps({"success": True, "result": result}).encode())
            with (self.subTest(name=name),
                  patch.object(common, "request", side_effect=[empty_result, inventory]) as network,
                  patch.object(daily, "now", return_value=NOW)):
                if name == "GT2 GitHub Actions":
                    self.assertEqual(service.access_expiry(), expires)
                else:
                    with self.assertRaisesRegex(daily.GateError, "nama token berbeda"):
                        service.access_expiry()
                self.assertEqual([request.args[0].split("?")[1] for request in network.call_args_list], [
                    "name=GT2+GitHub+Actions&per_page=10&page=1", "per_page=10&page=1",
                ])

    def test_existing_access_token_expiry_evidence_is_bound_to_its_client(self):
        service = daily.Target("account", "pages-token", {"CF-Access-Client-Id": "access-client"})
        expires = NOW + timedelta(hours=1)
        evidence = {"team": common.ACCESS_TEAM, "clientIdSha256": common.hash_bytes(b"access-client"),
                    "enabled": True, "expiresAt": expires.isoformat(),
                    "currentSecretStored": True, "previousSecretOverlap": False}
        with (patch.object(daily, "owner_comment", return_value=owner(101, "")) as source,
              patch.object(daily, "now", return_value=NOW), patch.object(daily, "record", return_value=evidence),
              patch.object(common, "request") as network):
            self.assertEqual(service.access_expiry("git", 101), expires)
            source.assert_called_once_with("git", 101)
            network.assert_not_called()
            for change in ({"clientIdSha256": common.hash_bytes(b"another-client")},
                           {"currentSecretStored": False}, {"previousSecretOverlap": True}):
                with patch.dict(evidence, change), self.assertRaisesRegex(daily.GateError, "berbeda"):
                    service.access_expiry("git", 101)

    def test_duration_uses_the_unedited_before_setup_checkpoint_as_lower_bound(self):
        earliest = datetime(2026, 12, 2, 15, 25, 19, tzinfo=timezone.utc)
        latest = earliest + timedelta(minutes=12)
        before = owner(daily.ACCESS_NOT_CREATED, "No new service credentials have yet been approved/configured.")
        installed = owner(daily.ACCESS_CREATED, "GT2 GitHub Actions GT2_EXISTING_ACCESS_CLIENT_ID GT2_EXISTING_ACCESS_CLIENT_SECRET")
        for note, time in ((before, earliest), (installed, latest)):
            note["created_at"] = note["updated_at"] = time.isoformat()

        evidence = {"team": common.ACCESS_TEAM, "clientIdSha256": common.hash_bytes(b"access-client"),
                    "enabled": True, "currentSecretStored": True, "previousSecretOverlap": False, "durationUnchanged": True,
                    "durationEvidence": {"hours": 24, "after": daily.ACCESS_NOT_CREATED, "installed": daily.ACCESS_CREATED}}
        record = owner(101, f"{daily.ACCESS_WINDOW_HEADER}\n```json\n{json.dumps(evidence)}\n```")
        records = {101: record, daily.ACCESS_NOT_CREATED: before, daily.ACCESS_CREATED: installed}
        with (patch.object(daily, "now", return_value=NOW),
              patch.object(daily, "issue_comment", side_effect=lambda _, issue, number: records[number])):
            self.assertEqual(daily.access_window_from_owner("git", 101, "access-client"), earliest + timedelta(hours=24))
            before["updated_at"] = latest.isoformat()
            with self.assertRaisesRegex(daily.GateError, "Urutan checkpoint"):
                daily.access_window_from_owner("git", 101, "access-client")
            before["updated_at"] = before["created_at"]
            evidence["durationUnchanged"] = False
            record["body"] = f"{daily.ACCESS_WINDOW_HEADER}\n```json\n{json.dumps(evidence)}\n```"
            with self.assertRaisesRegex(daily.GateError, "Bukti durasi"):
                daily.access_window_from_owner("git", 101, "access-client")

    def test_preflight_failure_shows_only_fingerprint_after_live_service_auth(self):
        fake_id = "access-client-private-fixture"
        service = Mock(auth={"CF-Access-Client-Id": fake_id})
        service.pages_expiry.return_value = NOW + timedelta(hours=1)
        service.access_expiry.side_effect = daily.GateError("Metadata belum lengkap")
        service.preflight.return_value = []
        messages = StringIO()
        with (patch.dict(daily.os.environ, GT2_RELEASE_EVIDENCE=""),
              patch.object(daily, "now", return_value=NOW), patch.object(common, "dispatch_commit", return_value=COMMIT),
              patch.object(daily, "candidate_manifest", return_value={}), patch.object(daily, "target", return_value=service),
              redirect_stdout(messages), self.assertRaisesRegex(daily.GateError, "Metadata belum lengkap")):
            daily.preflight(Path("/candidate"), Path("/withdrawal"))
        service.preflight.assert_called_once()
        self.assertIn(common.hash_bytes(fake_id.encode("utf-8")), messages.getvalue())
        self.assertNotIn(fake_id, messages.getvalue())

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

    def test_preflight_checks_exact_review_artifacts_and_alias_before_write_run(self):
        gate = self.gate() | {"expiresAt": NOW + timedelta(hours=1)}
        service = Mock()
        service.pages_expiry.return_value = NOW + timedelta(hours=2)
        service.access_expiry.return_value = NOW + timedelta(hours=2)
        service.preflight.return_value = []
        with (patch.dict(daily.os.environ, GITHUB_TOKEN="test", GT2_RELEASE_EVIDENCE="100"),
              patch.object(daily, "now", return_value=NOW), patch.object(common, "dispatch_commit", return_value=COMMIT),
              patch.object(daily, "load_gate", return_value=gate), patch.object(daily, "check_review") as review,
              patch.object(daily, "reviewed_artifacts", return_value=({"assets/index-test.js": "digest"}, {})) as artifacts,
              patch.object(daily, "target", return_value=service)):
            daily.preflight(Path("/candidate"), Path("/withdrawal"))
            review.assert_called_once_with("test", COMMIT, gate)
            artifacts.assert_called_once_with(Path("/candidate"), Path("/withdrawal"), gate)
            service.preflight.assert_called_once_with(daily.STABLE_ASSET, {"assets/index-test.js": "digest"}, gate)
            service.preflight.reset_mock()
            artifacts.side_effect = daily.GateError("Hash kandidat atau penarikan berbeda dari gate.")
            with self.assertRaisesRegex(daily.GateError, "Hash kandidat"):
                daily.preflight(Path("/candidate"), Path("/withdrawal"))
            service.preflight.assert_not_called()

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
              patch.object(wrangler, "verify_cli"),
              patch.object(subprocess, "run", side_effect=subprocess.TimeoutExpired("wrangler", 100)) as process):
            self.assertEqual(service.upload(Path("/candidate"), set(), COMMIT, "message"), candidate)
            process.assert_called_once()
            args = process.call_args.args[0]
            self.assertEqual(args[args.index("--project-name") + 1], common.PROJECT)
            self.assertEqual(args[args.index("--branch") + 1], daily.BRANCH)
        candidate["latest_stage"]["status"] = "failure"
        candidate["aliases"] = []
        with (patch.object(service, "previews", return_value=[candidate]), patch.object(service, "reference"),
              patch.object(daily.time, "sleep")):
            self.assertEqual(service.observe(set(), COMMIT, "message"), candidate)
            candidate["latest_stage"]["status"] = "success"
            self.assertEqual(service.observe(set(), COMMIT, "message"), candidate)

    def test_wrangler_patch_exits_after_one_post_on_provider_retry_code(self):
        module = b"prefix\n" + wrangler.ORIGINAL + b"\nsuffix"
        expected = b"prefix\n" + wrangler.SINGLE_POST + b"\nsuffix"
        with TemporaryDirectory() as work:
            cli = Path(work) / "cli.js"
            cli.write_bytes(module)
            with (patch.object(wrangler, "UPSTREAM", wrangler.digest(module)),
                  patch.object(wrangler, "PATCHED", wrangler.digest(expected))):
                with self.assertRaises(ValueError):
                    wrangler.verify_cli(cli)
                wrangler.patch_cli(cli)
                wrangler.verify_cli(cli)
                self.assertEqual(cli.read_bytes(), expected)
                with self.assertRaises(ValueError):
                    wrangler.patch_cli(cli)
        test = """
import assert from 'node:assert/strict';
let calls = 0;
const accountId = 'account', projectName = 'project', COMPLIANCE_REGION_CONFIG_PUBLIC = 'test', formData = 'dummy';
async function fetchResult$2(region, url, init) {
  calls++;
  assert.equal(url, '/accounts/account/pages/projects/project/deployments');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  throw Object.assign(new Error('fixture'), { code: 8000000 });
}
async function deploy() {
""" + wrangler.SINGLE_POST.decode() + """
}
await assert.rejects(deploy(), { code: 8000000 });
assert.equal(calls, 1);
"""
        subprocess.run(["node", "--input-type=module"], input=test, text=True, check=True)

    def run_publish(self, *, failed_verify=False, alias_moved=False, bad_hash=False, withdrawal_public=False, detached=False,
                    rejected=False, expiring=False):
        gate = self.gate()
        gate.update(candidate=common.manifest_digest({}), withdrawal=common.manifest_digest({}),
                    reviewPr=57, reviewComment=100, expiresAt=NOW + timedelta(hours=1))
        if bad_hash:
            gate["candidate"] = "e" * 64
        candidate = preview(NEW_ID, "GT2 Hosted Daily 5", status="failure" if rejected else "success",
                            active=not (detached or rejected))
        withdrawal = preview(WITHDRAW_ID, "GT2 Hosted Daily withdrawal 5")
        service = Mock(auth={})
        service.pages_expiry.return_value = NOW + timedelta(hours=2)
        service.access_expiry.return_value = NOW + timedelta(minutes=6 if expiring else 60)
        service.preflight.return_value = []
        service.previews.return_value = [withdrawal if alias_moved else candidate]
        service.upload.side_effect = [candidate, withdrawal]
        service.pages.side_effect = [preview(NEW_ID, "GT2 Hosted Daily 5", active=False), {}, None]
        if withdrawal_public:
            verify = [daily.GateError("Access alias menerima anonim"), daily.GateError("Access penarikan menerima anonim")]
        elif failed_verify:
            verify = [daily.GateError("hash differs"), None, None]
        else:
            verify = [None, None]
        with (TemporaryDirectory() as withdrawal_path,
              patch.dict(daily.os.environ, GITHUB_TOKEN="test", GITHUB_RUN_ID="5", GITHUB_RUN_ATTEMPT="1"),
              patch.object(daily, "now", return_value=NOW), patch.object(common, "dispatch_commit", return_value=COMMIT),
              patch.object(daily, "load_gate", return_value=gate), patch.object(daily, "candidate_manifest", return_value={}),
              patch.object(common, "manifest", return_value={}), patch.object(daily, "check_review"),
              patch.object(common, "github", return_value={"object": {"sha": COMMIT}}), patch.object(daily, "once"),
              patch.object(daily, "target", return_value=service), patch.object(daily, "verify_files", side_effect=verify)):
            if bad_hash:
                with self.assertRaisesRegex(daily.GateError, "Hash kandidat"):
                    daily.publish(Path("/candidate"), Path(withdrawal_path))
            elif rejected or expiring:
                with self.assertRaisesRegex(daily.GateError, "Cloudflare menolak" if rejected else "Waktu kredensial"):
                    daily.publish(Path("/candidate"), Path(withdrawal_path))
            elif failed_verify or withdrawal_public or detached:
                with self.assertRaisesRegex(daily.GateError, "Proteksi halaman penarikan" if withdrawal_public else "telah dihapus"):
                    daily.publish(Path("/candidate"), Path(withdrawal_path))
            else:
                daily.publish(Path("/candidate"), Path(withdrawal_path))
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

    def test_alias_race_never_overwrites_new_holder(self):
        service = self.run_publish(failed_verify=True, alias_moved=True)
        service.upload.assert_called_once()
        self.assertIn(call(f"/deployments/{NEW_ID}?force=false", "DELETE"), service.pages.call_args_list)

    def test_access_failure_still_removes_exact_public_candidate(self):
        service = self.run_publish(withdrawal_public=True)
        self.assertEqual(service.upload.call_count, 2)
        self.assertIn(call(f"/deployments/{NEW_ID}?force=false", "DELETE"), service.pages.call_args_list)

    def test_provider_rejection_stops_without_withdrawal_or_delete(self):
        service = self.run_publish(rejected=True)
        service.upload.assert_called_once()
        service.pages.assert_not_called()

    def test_credential_window_is_verified_before_any_upload(self):
        service = self.run_publish(expiring=True)
        service.upload.assert_not_called()
        service.preflight.assert_not_called()

    def test_success_without_alias_is_cleaned_up_without_another_upload(self):
        service = self.run_publish(detached=True)
        service.upload.assert_called_once()
        self.assertIn(call(f"/deployments/{NEW_ID}?force=false", "DELETE"), service.pages.call_args_list)


if __name__ == "__main__":
    unittest.main()
