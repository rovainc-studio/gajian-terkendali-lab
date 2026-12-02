import json
import os
from io import BytesIO
from pathlib import Path
import shutil
from types import SimpleNamespace
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from urllib.error import HTTPError

import release


class ReleaseGateTest(unittest.TestCase):
    def setUp(self):
        self.commit = "a" * 40
        self.env = {
            "GITHUB_REPOSITORY": release.REPO,
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_SHA": self.commit,
            "GT2_REVIEWED_SHA": self.commit,
            "GITHUB_RUN_ID": "42",
            "GITHUB_RUN_ATTEMPT": "1",
            "GT2_RELEASE_EVIDENCE": "123",
            "GITHUB_TOKEN": "test-evidence-token",
        }
        self.gate = {
            "commit": self.commit, "reviewedHead": "b" * 40, "reviewedBase": "f" * 40,
            "reviewPr": 48, "reviewComment": 314, "candidate": "c" * 64, "withdrawal": "d" * 64,
            "stableDeployment": "12345678-abcd-abcd-abcd-1234567890ab",
            "previousPreviewDeployment": "none",
            "accessTeam": release.ACCESS_TEAM, "protectedPreview": "12345678.gt2-native-alpha.pages.dev",
            "stableAsset": "assets/index-a.js", "previewAsset": "assets/index-b.js", "freePlan": True,
            "freeRemaining": 2, "wildcardPreviewAccess": True,
            "project": release.PROJECT, "branch": release.BRANCH,
            "expiresAt": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
        }

    def read(self, *, bootstrap=False, **extras):
        evidence = {"author_association": "OWNER", "issue_url": f"https://api.github.com/repos/{release.REPO}/issues/41",
                    "id": 123, "user": {"login": release.BOOTSTRAP_OWNER},
                    "body": "GT2 private release evidence\n\n```json\n" + json.dumps(self.gate | extras) + "\n```"}
        with (patch.dict(os.environ, self.env, clear=True), patch.object(release, 'github', return_value=[evidence] if bootstrap else evidence)):
            return release.load_gate(bootstrap=bootstrap)

    def test_bootstrap_evidence_is_bound_to_issue_and_named_owner(self):
        trusted = {"id": 123, "user": {"login": release.BOOTSTRAP_OWNER}}
        with patch.object(release, "github", return_value=[trusted]) as github:
            self.assertEqual(release.bootstrap_comment("test-only", 41, "123"), trusted)
            github.assert_called_once_with("test-only", "/issues/41/comments?per_page=100")
        with patch.object(release, "github", return_value=[trusted | {"user": {"login": "someone-else"}}]):
            with self.assertRaisesRegex(release.GateError, "owner"):
                release.bootstrap_comment("test-only", 41, "123")

    def test_only_proven_prewrite_rejection_is_exempt(self):
        run_id, (head_sha, job_id) = next(iter(release.PREWRITE_REJECTIONS.items()))
        run = {"id": run_id, "head_sha": head_sha}
        job = {"id": job_id, "name": release.BOOTSTRAP_JOB, "conclusion": "failure"}
        with patch.dict(os.environ, self.env, clear=True):
            for head in (run["head_sha"], self.commit):
                runs = {"total_count": 1, "workflow_runs": [run | {"head_sha": head}]}
                with patch.object(release, "github", side_effect=[runs, {"total_count": 1, "jobs": [job]}]):
                    if head == head_sha:
                        release.first_bootstrap_attempt("test-only", release.BOOTSTRAP_JOB)
                    else:
                        with self.assertRaisesRegex(release.GateError, "sebelumnya ditemukan"):
                            release.first_bootstrap_attempt("test-only", release.BOOTSTRAP_JOB)

    def test_bootstrap_without_numeric_quota_requires_cost_sources_and_a_new_alias(self):
        del self.gate["freeRemaining"]
        self.gate.update(bootstrap=True, canary="a" * 64, staticDirectUploadFree=True,
                         costSources=release.BOOTSTRAP_COST_SOURCES, bootstrapApproval=7351035219)
        self.assertEqual(self.read(bootstrap=True), self.gate)
        for wrong in ({"freeRemaining": 500}, {"staticDirectUploadFree": False}, {"costSources": []},
                      {"previousPreviewDeployment": self.gate["stableDeployment"]}):
            with self.subTest(wrong=wrong), self.assertRaises(release.GateError):
                self.read(bootstrap=True, **wrong)

    def test_bootstrap_refuses_reruns_prior_attempts_and_incomplete_history(self):
        runs = {"total_count": 2, "workflow_runs": [{"id": 40}, {"id": 42}]}
        jobs = {"total_count": 1, "jobs": [{"name": release.BOOTSTRAP_JOB, "conclusion": "failure"}]}
        with patch.dict(os.environ, self.env, clear=True):
            with patch.object(release, "github", side_effect=[runs, jobs]):
                with self.assertRaisesRegex(release.GateError, "sebelumnya ditemukan"):
                    release.first_bootstrap_attempt("test-only", release.BOOTSTRAP_JOB)
            with patch.object(release, "github", return_value=runs | {"total_count": 101}):
                with self.assertRaisesRegex(release.GateError, "sepenuhnya"):
                    release.first_bootstrap_attempt("test-only", release.BOOTSTRAP_JOB)
            with patch.dict(os.environ, {"GITHUB_RUN_ATTEMPT": "2"}):
                with self.assertRaisesRegex(release.GateError, "dijalankan ulang"):
                    release.first_bootstrap_attempt("test-only", release.BOOTSTRAP_JOB)

    def test_bootstrap_uploads_only_dummy_even_when_readback_fails(self):
        directory = release.ROOT / "canary"
        entries = release.canary_manifest(directory)
        gate = self.gate | {"canary": release.manifest_digest(entries)}
        stable = {"id": gate["stableDeployment"], "environment": "production", "latest_stage": {"status": "success"}}
        project = {"name": release.PROJECT, "subdomain": release.HOST, "production_branch": "main", "canonical_deployment": stable}
        preview = {"id": "23456789-abcd-abcd-abcd-1234567890ab", "environment": "preview",
                   "url": f"https://{gate['protectedPreview']}", "aliases": [release.ALIAS],
                   "latest_stage": {"name": "deploy", "status": "success"},
                   "deployment_trigger": {"metadata": {"branch": release.BRANCH, "commit_hash": self.commit,
                                                        "commit_message": release.BOOTSTRAP + " 42/1"}}}

        for fail in (False, True):
            uploaded = []

            def pages(_account, _token, path, method, _allow_missing=False):
                self.assertEqual(method, "GET")
                if path.startswith("/deployments?"):
                    return uploaded
                if path == f"/deployments/{stable['id']}":
                    return stable
                self.assertEqual(path, "")
                return project

            def wrangler(args, **_kwargs):
                self.assertEqual(args[3], str(directory))
                self.assertEqual(args[args.index('--branch') + 1], release.BRANCH)
                uploaded.append(preview)
                return SimpleNamespace(returncode=0)

            review = {"issue_url": "https://api.github.com/issues/48", "author_association": "OWNER",
                      "body": "GT2 independent review: pass " + "b" * 40 + " " + "f" * 40}
            pr = {"merged": True, "base": {"ref": "main"}, "merge_commit_sha": self.commit, "head": {"sha": "b" * 40}}
            merge = {"parents": [{"sha": "f" * 40}, {"sha": "b" * 40}], "message": "[CF-Pages-Skip]"}
            env = self.env | {"CLOUDFLARE_ACCOUNT_ID": "a" * 32, "CLOUDFLARE_API_TOKEN": "test-only",
                              "CF_ACCESS_CLIENT_ID": "test-id", "CF_ACCESS_CLIENT_SECRET": "test-only", "PATH": "/tmp"}
            with (patch.dict(os.environ, env, clear=True), patch.object(release, "load_gate", return_value=gate),
                  patch.object(release, "github", side_effect=[{"object": {"sha": self.commit}}, pr, merge, [review | {"id": 314, "user": {"login": release.BOOTSTRAP_OWNER}}]]),
                  patch.object(release, "first_bootstrap_attempt") as attempt, patch.object(release, "cloudflare", side_effect=pages),
                  patch.object(release, "access_required"), patch.object(release, "access_read"),
                  patch.object(release.subprocess, "run", side_effect=wrangler) as run,
                  patch.object(release, "verify_host", side_effect=release.GateError("hash mismatch") if fail else None) as verify):
                if fail:
                    with self.assertRaisesRegex(release.GateError, "hash mismatch"):
                        release.deploy(directory, Path('/tmp/withdrawal'), bootstrap=True)
                    self.assertEqual(verify.call_count, 1)
                else:
                    release.deploy(directory, Path('/tmp/withdrawal'), bootstrap=True)
                    self.assertEqual(verify.call_count, 2)
                run.assert_called_once()
                attempt.assert_called_once_with("test-evidence-token", release.BOOTSTRAP_JOB)

    def test_requires_manual_reviewed_main_and_current_evidence(self):
        self.assertEqual(self.read(), self.gate)
        for key, value in [
            ("expiresAt", "2020-01-01T00:00:00Z"), ("freeRemaining", 1), ("wildcardPreviewAccess", False),
            ("protectedPreview", "evil.example"), ("commit", "f" * 40), ("project", "other"),
        ]:
            with self.subTest(key=key), self.assertRaises(release.GateError):
                self.read(**{key: value})
        self.env["GITHUB_EVENT_NAME"] = "pull_request"
        with self.assertRaises(release.GateError):
            self.read()

    def test_access_redirect_never_treats_public_asset_as_protected(self):
        team = self.gate["accessTeam"]
        for status, host in [(200, team), (302, "evil.example"), (403, team)]:
            with patch.object(release, "request", return_value=(status, {"Location": f"https://{host}/cdn-cgi/access/login/test"}, b"")):
                with self.assertRaises(release.GateError):
                    release.access_required(release.ALIAS, "/assets/index-a.js", team)
        with patch.object(release, "request", return_value=(302, {"Location": f"https://{team}/cdn-cgi/access/login/test"}, b"")):
            release.access_required(release.ALIAS, "/", team)

    def test_preflight_uses_confirmed_secrets_only_for_a_read(self):
        env = self.env | {"CLOUDFLARE_ACCOUNT_ID": "a" * 32, "CLOUDFLARE_API_TOKEN": "test-only",
                          "CF_ACCESS_CLIENT_ID": "test-id", "CF_ACCESS_CLIENT_SECRET": "test-only"}
        project = {"name": release.PROJECT, "subdomain": release.HOST, "production_branch": "main",
                   "canonical_deployment": {"environment": "production", "id": self.gate["stableDeployment"]}}
        rollback = project["canonical_deployment"] | {"latest_stage": {"status": "success"}}
        immutable = self.gate["protectedPreview"]
        previews = [{"environment": "preview", "latest_stage": {"status": "success"}, "url": "https://unapproved.example/"},
                    {"environment": "preview", "latest_stage": {"status": "success"}, "url": f"https://{immutable}/"}]
        creds = {"CF-Access-Client-Id": "test-id", "CF-Access-Client-Secret": "test-only"}
        for fail in (False, True):
            with (self.subTest(fail=fail), patch.dict(os.environ, env, clear=True),
                  patch.object(release, 'cloudflare', side_effect=[project, rollback, previews]) as cloud,
                  patch.object(release, 'manifest', return_value={"assets/index-a.js": "hash"}),
                  patch.object(release, 'access_team', return_value=release.ACCESS_TEAM if not fail else "other.cloudflareaccess.com") as probe,
                  patch.object(release, 'access_read', return_value=({}, b'<script src="/assets/index-a.js"></script>')) as read,
                  patch.object(release.subprocess, 'run') as execute):
                if fail:
                    with self.assertRaisesRegex(release.GateError, 'seluruh rute'):
                        release.preflight(Path('/tmp/candidate'), Path('/tmp/withdrawal'))
                else:
                    release.preflight(Path('/tmp/candidate'), Path('/tmp/withdrawal'))
                self.assertEqual(cloud.call_count, 3)
                probe.assert_any_call(release.ALIAS, '/assets/index-a.js')
                read.assert_any_call(release.HOST, '/', creds)
                read.assert_any_call(immutable, '/assets/index-a.js', creds)
                self.assertEqual(read.call_count, 4)
                execute.assert_not_called()

    def test_service_transport_has_descriptive_agent_and_never_follows_redirect(self):
        headers = {"CF-Access-Client-Id": "test-id", "CF-Access-Client-Secret": "test-only"}
        location = "https://unapproved.example/"
        with patch.object(release, "build_opener") as opener:
            open_request = opener.return_value.open
            open_request.side_effect = HTTPError(f"https://{release.ALIAS}/", 302, "redirect", {"Location": location}, BytesIO())
            with self.assertRaisesRegex(release.GateError, "HTTP 302"):
                release.access_read(release.ALIAS, "/", headers)
            open_request.assert_called_once()
            request = open_request.call_args.args[0]
            self.assertEqual(request.header_items(), [("Cf-access-client-id", "test-id"),
                             ("Cf-access-client-secret", "test-only"), ("User-agent", release.USER_AGENT)])
            self.assertEqual(request.get_method(), "GET")
            self.assertIsNone(opener.call_args.args[0].redirect_request(request, None, 302, "redirect", {}, location))
            with self.assertRaisesRegex(release.GateError, "di luar cakupan"):
                release.access_read("unapproved.example", "/", headers)
            open_request.assert_called_once()

    def test_artifact_allowlist_and_deterministic_hashes(self):
        source = release.ROOT / "../../dist-layout4-private"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            candidate = root / "candidate"
            shutil.copytree(source, candidate)
            self.assertEqual(release.manifest(candidate), release.manifest(source))
            release.prepare(candidate, root / "withdrawal")
            self.assertNotEqual(release.manifest_digest(release.manifest(candidate)),
                                release.manifest_digest(release.manifest(root / "withdrawal", withdrawal=True)))
            (candidate / "secret.txt").write_text("synthetic marker")
            with self.assertRaises(release.GateError):
                release.manifest(candidate)

    def test_does_not_upload_when_access_fails_and_withdraws_failed_preview(self):
        self.gate['candidate'] = self.gate['withdrawal'] = release.manifest_digest({})
        env = dict(CLOUDFLARE_ACCOUNT_ID='a' * 32, CLOUDFLARE_API_TOKEN='test-only',
                   CF_ACCESS_CLIENT_ID='test-id', CF_ACCESS_CLIENT_SECRET='test-secret', GITHUB_TOKEN='test-only',
                   GITHUB_RUN_ID='42', GITHUB_RUN_ATTEMPT='1')
        github = [{"object": {"sha": self.commit}},
                  {"merged": True, "base": {"ref": "main"}, "merge_commit_sha": self.commit, "head": {"sha": "b" * 40}},
                  {"parents": [{"sha": "f" * 40}, {"sha": "b" * 40}], "message": "[CF-Pages-Skip] synthetic merge"},
                  {"author_association": "OWNER", "issue_url": "https://api.github.com/issues/48",
                   "body": "GT2 independent review: pass " + "b" * 40 + " " + "f" * 40}]
        project = {"name": release.PROJECT, "subdomain": release.HOST, "source": None, "production_branch": "main",
                   "canonical_deployment": {"id": self.gate['stableDeployment'], "environment": "production"}}
        published, deleted = [], []

        def pages(_account, _token, path, method, _allow_missing):
            if path.startswith('/deployments?'):
                return published.copy()
            if path.startswith('/deployments/'):
                ident = path.rsplit('/', 1)[-1].split('?')[0]
                if method == 'DELETE':
                    self.assertTrue(path.endswith('?force=false'))
                    deleted.append(ident)
                return next((row for row in published if row['id'] == ident and ident not in deleted), None)
            return project

        def wrangler(args, **_kwargs):
            self.assertEqual(args[args.index('--project-name') + 1], release.PROJECT)
            self.assertEqual(args[args.index('--branch') + 1], release.BRANCH)
            message = args[args.index('--commit-message') + 1]
            index = len(published) + 1
            for old in published:
                old['aliases'] = []
            published.append({"id": f"{index:08d}-abcd-abcd-abcd-1234567890ab", "environment": "preview",
                              "url": f"https://{index:08d}.{release.HOST}", "aliases": ["https://" + release.ALIAS],
                              "latest_stage": {"name": "deploy", "status": "success"}, "deployment_trigger": {
                                  "metadata": {"branch": release.BRANCH, "commit_hash": self.commit, "commit_message": message}}})
            return SimpleNamespace(returncode=0)

        for blocked in (True, False):
            with (patch.dict(os.environ, env), patch.object(release, 'load_gate', return_value=self.gate),
                  patch.object(release, 'manifest', return_value={}), patch.object(release, 'github', side_effect=github),
                  patch.object(release, 'cloudflare', side_effect=pages), patch.object(release, 'request', return_value=(200, {}, b'')),
                  patch.object(release, 'access_required', side_effect=release.GateError('Access gagal') if blocked else None),
                  patch.object(release.subprocess, 'run', side_effect=wrangler),
                  patch.object(release, 'verify_host', side_effect=[release.GateError('hash salah'), None, None])):
                with self.assertRaisesRegex(release.GateError, 'Access gagal' if blocked else 'deployment gagal telah dihapus'):
                    release.deploy(Path('/tmp/candidate'), Path('/tmp/withdrawal'))
            if blocked:
                self.assertEqual(published, [])
        self.assertEqual([item['deployment_trigger']['metadata']['commit_message'] for item in published],
                         [release.REVIEW + ' 42/1', release.WITHDRAW + ' 42/1'])
        self.assertEqual(deleted, [published[0]['id']])


    def test_bootstrapped_publish_makes_at_most_one_candidate_and_withdrawal(self):
        canary_manifest = release.canary_manifest(release.ROOT / "canary")
        root = self.gate["protectedPreview"]
        canary_id = "23456789-abcd-abcd-abcd-1234567890ab"
        gate = self.gate | dict(bootstrapCandidate=True, previousPreviewDeployment=canary_id,
                                canary=release.manifest_digest(canary_manifest),
                                candidate=release.manifest_digest({}), withdrawal=release.manifest_digest({}))
        stable = {"id": gate["stableDeployment"], "environment": "production", "latest_stage": {"status": "success"}}
        project = {"name": release.PROJECT, "subdomain": release.HOST, "production_branch": "main",
                   "canonical_deployment": stable}
        review = {"issue_url": "https://api.github.com/issues/48", "author_association": "OWNER",
                  "body": "GT2 independent review: pass " + "b" * 40 + " " + "f" * 40}
        pr = {"merged": True, "base": {"ref": "main"}, "merge_commit_sha": self.commit, "head": {"sha": "b" * 40}}
        merge = {"parents": [{"sha": "f" * 40}, {"sha": "b" * 40}], "message": "[CF-Pages-Skip]"}
        run_info = {"head_sha": self.commit, "event": "workflow_dispatch", "path": ".github/workflows/gt2-layout4-private.yml"}
        env = self.env | {"CLOUDFLARE_ACCOUNT_ID": "a" * 32, "CLOUDFLARE_API_TOKEN": "test-only",
                          "CF_ACCESS_CLIENT_ID": "test-id", "CF_ACCESS_CLIENT_SECRET": "test-only", "PATH": "/tmp"}

        for outcome, expected, error in [
            ("success", [release.REVIEW], None),
            ("bad hash", [release.REVIEW, release.WITHDRAW], "deployment gagal telah dihapus"),
            ("accepted without alias", [release.REVIEW, release.WITHDRAW], "deployment gagal telah dihapus"),
            ("rejected", [release.REVIEW], "Status rollback"),
            ("failed canary", [], "canary belum lulus"),
        ]:
            with self.subTest(outcome=outcome):
                published = [{
                    "id": canary_id, "environment": "preview", "url": f"https://{root}", "aliases": [release.ALIAS],
                    "latest_stage": {"status": "success"}, "deployment_trigger": {"metadata": {
                        "branch": release.BRANCH, "commit_hash": self.commit, "commit_message": release.BOOTSTRAP + " 41/1",
                    }},
                }]
                uploads, deleted = [], []

                def pages(_account, _token, path, method, _allow_missing=False):
                    if path.startswith('/deployments?'):
                        return published.copy()
                    if path.startswith("/deployments/"):
                        ident = path.rsplit("/", 1)[-1].split("?")[0]
                        if ident == stable["id"]:
                            return stable
                        if method == "DELETE":
                            self.assertTrue(path.endswith("?force=false"))
                            deleted.append(ident)
                        return next((item for item in published if item["id"] == ident and ident not in deleted), None)
                    return project

                def wrangler(args, **_kwargs):
                    message = args[args.index("--commit-message") + 1]
                    kind = message.rsplit(" ", 1)[0]
                    uploads.append(kind)
                    unaliased = kind == release.REVIEW and outcome in ("accepted without alias", "rejected")
                    if not unaliased:
                        for old in published:
                            old["aliases"] = []
                    index = len(published) + 1
                    published.append({
                        "id": f"{index:08d}-abcd-abcd-abcd-1234567890ab", "environment": "preview",
                        "url": f"https://{index:08d}.{release.HOST}", "aliases": [] if unaliased else [release.ALIAS],
                        "latest_stage": {"name": "deploy", "status": "failure" if unaliased and outcome == "rejected" else "success"},
                        "deployment_trigger": {"metadata": {"branch": release.BRANCH, "commit_hash": self.commit, "commit_message": message}},
                    })
                    return SimpleNamespace(returncode=int(unaliased))

                ci = {"total_count": 1, "jobs": [{"name": release.BOOTSTRAP_JOB,
                      "conclusion": "failure" if outcome == "failed canary" else "success"}]}
                reads = [None, None, release.GateError("hash salah"), None, None] if outcome == "bad hash" else None
                with (patch.dict(os.environ, env, clear=True), patch.object(release, "load_gate", return_value=gate),
                      patch.object(release, "github", side_effect=[{"object": {"sha": self.commit}}, pr, merge, [review | {"id": 314, "user": {"login": release.BOOTSTRAP_OWNER}}], run_info, ci]),
                      patch.object(release, "first_bootstrap_attempt"), patch.object(release, "cloudflare", side_effect=pages),
                      patch.object(release, "manifest", return_value={}), patch.object(release, "access_required"),
                      patch.object(release, "access_read"), patch.object(release.subprocess, "run", side_effect=wrangler),
                      patch.object(release, "verify_host", side_effect=reads)):
                    if error is None:
                        release.deploy(Path("/tmp/candidate"), Path("/tmp/withdrawal"), from_bootstrap=True)
                    else:
                        with self.assertRaisesRegex(release.GateError, error):
                            release.deploy(Path("/tmp/candidate"), Path("/tmp/withdrawal"), from_bootstrap=True)
                self.assertEqual(uploads, expected)
                self.assertEqual(deleted, [published[1]["id"]] if release.WITHDRAW in expected else [])


if __name__ == "__main__":
    unittest.main()
