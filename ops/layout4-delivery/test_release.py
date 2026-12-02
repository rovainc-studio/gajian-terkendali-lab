import json
import os
from pathlib import Path
import shutil
from types import SimpleNamespace
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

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
        }
        self.gate = {
            "commit": self.commit, "reviewedHead": "b" * 40, "reviewedBase": "f" * 40,
            "reviewPr": 48, "reviewComment": 314, "candidate": "c" * 64, "withdrawal": "d" * 64,
            "stableDeployment": "12345678-abcd-abcd-abcd-1234567890ab",
            "previousPreviewDeployment": "none",
            "accessTeam": "test-team.cloudflareaccess.com", "protectedPreview": "12345678.gt2-native-alpha.pages.dev",
            "stableAsset": "assets/index-a.js", "previewAsset": "assets/index-b.js", "freePlan": True,
            "freeRemaining": 2, "wildcardPreviewAccess": True,
            "evidence": f"https://github.com/{release.REPO}/issues/41#issuecomment-123",
            "expiresAt": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
        }

    def read(self, **extras):
        with patch.dict(os.environ, self.env | {"GT2_PRIVATE_RELEASE": json.dumps(self.gate | extras)}, clear=True):
            return release.load_gate()

    def test_requires_manual_reviewed_main_and_current_evidence(self):
        self.assertEqual(self.read(), self.gate)
        for key, value in [
            ("expiresAt", "2020-01-01T00:00:00Z"), ("freeRemaining", 1), ("wildcardPreviewAccess", False),
            ("protectedPreview", "evil.example"), ("commit", "f" * 40),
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
        evidence = {key: value for key, value in self.gate.items() if key != "evidence"}
        evidence.update(project=release.PROJECT, branch=release.BRANCH)
        github.append({"author_association": "OWNER", "issue_url": f"https://api.github.com/repos/{release.REPO}/issues/41",
                       "body": "GT2 private release evidence\n\n```json\n" + json.dumps(evidence) + "\n```"})
        project = {"name": release.PROJECT, "subdomain": release.HOST, "source": None, "production_branch": "main",
                   "canonical_deployment": {"id": self.gate['stableDeployment']}}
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

        for blocked in ('evidence', 'access', None):
            responses = github if blocked != 'evidence' else [*github[:-1], {**github[-1], 'body': 'Bukti tidak cocok.'}]
            with (patch.dict(os.environ, env), patch.object(release, 'load_gate', return_value=self.gate),
                  patch.object(release, 'manifest', return_value={}), patch.object(release, 'github', side_effect=responses),
                  patch.object(release, 'cloudflare', side_effect=pages), patch.object(release, 'request', return_value=(200, {}, b'')),
                  patch.object(release, 'access_required', side_effect=release.GateError('Access gagal') if blocked == 'access' else None),
                  patch.object(release.subprocess, 'run', side_effect=wrangler),
                  patch.object(release, 'verify_host', side_effect=[release.GateError('hash salah'), None, None])):
                expected = {'evidence': 'Bukti Issue #41 tidak cocok', 'access': 'Access gagal', None: 'deployment gagal telah dihapus'}
                with self.assertRaisesRegex(release.GateError, expected[blocked]):
                    release.deploy(Path('/tmp/candidate'), Path('/tmp/withdrawal'))
            if blocked:
                self.assertEqual(published, [])
        self.assertEqual([item['deployment_trigger']['metadata']['commit_message'] for item in published],
                         [release.REVIEW + ' 42/1', release.WITHDRAW + ' 42/1'])
        self.assertEqual(deleted, [published[0]['id']])


if __name__ == "__main__":
    unittest.main()
