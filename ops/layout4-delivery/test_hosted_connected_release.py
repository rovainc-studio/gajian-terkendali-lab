from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

import hosted_connected_release as gate


class HostedConnectedReleaseTests(unittest.TestCase):
    def test_manifest_allows_only_the_connected_bundle_and_pinned_headers(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "assets").mkdir()
            (root / "licenses").mkdir()
            files = {"404.html": b"404", "index.html": b"index",
                     "_headers": gate.HEADERS_PATH.read_bytes(), gate.daily.LICENSE: b"licenses",
                     "assets/index-a-b.js": b"app", "assets/index-c.css": b"css",
                     "assets/hosted-app-d.js": gate.ORIGIN.encode() + b" accounts.google.com/gsi/client",
                     "assets/hosted-app-e.css": b"css"}
            for name, data in files.items():
                (root / name).write_bytes(data)
            self.assertEqual(set(gate.manifest(root)), set(files))
            (root / "favicon.ico").write_bytes(b"icon fixture")
            with self.assertRaisesRegex(gate.GateError, "Berkas ikon GT2 belum lengkap"):
                gate.manifest(root)
            (root / "apple-touch-icon.png").write_bytes(b"touch icon fixture")
            self.assertEqual(set(gate.manifest(root)), {*files, "favicon.ico", "apple-touch-icon.png"})
            (root / "assets/index-a-b.js").write_bytes(b"localhost:5173")
            with self.assertRaisesRegex(gate.GateError, "profil Hosted Connected"):
                gate.manifest(root)

    def test_publish_requires_authorization_before_any_provider_call(self):
        digest = gate.common.manifest_digest({"index.html": "dummy"})
        with (patch.object(gate, "manifest", return_value={"index.html": "dummy"}),
              patch.object(gate.common, "dispatch_commit", return_value="a" * 40),
              patch.dict(gate.os.environ, {"GITHUB_TOKEN": "fixture", "GT2_HOSTED_CANDIDATE": "b" * 40}),
              patch.object(gate, "authorize", side_effect=gate.GateError("scope mismatch")),
              patch.object(gate, "live") as provider):
            with self.assertRaisesRegex(gate.GateError, "scope mismatch"):
                gate.main("publish", Path("fixture"), digest)
            provider.assert_not_called()

    def test_postflight_uses_canonical_root_for_authenticated_html(self):
        identity = "11111111-1111-1111-1111-111111111111"
        immutable = "11111111." + gate.HOST
        deployment = {"id": identity, "url": "https://" + immutable, "aliases": ["https://" + gate.HOST],
                      "environment": "production", "latest_stage": {"status": "success"}}
        service = Mock(auth={"example": "fixture"})
        service.production.return_value = deployment
        service.deployments.return_value = [deployment]
        content = {"index.html": b"root", "404.html": b"404"}
        headers = dict(line.strip().split(": ", 1) for line in gate.HEADERS_PATH.read_text().splitlines()[1:])

        def fetch(url, auth):
            self.assertEqual(auth, service.auth)
            if url.endswith("/index.html"):
                return 308, {"Location": "/"}, b""
            if url.endswith("/"):
                return 200, headers, content["index.html"]
            return 404, headers, content["404.html"]

        entries = {name: gate.common.hash_bytes(body) for name, body in content.items()}
        with (patch.object(gate, "verify_private") as private, patch.object(gate, "check_legacy"),
              patch.object(gate.common, "request", side_effect=fetch) as request):
            gate.verify_live(service, deployment, entries)
        self.assertFalse(any(call.args[0].endswith("/index.html") for call in request.call_args_list))
        for host in (gate.HOST, immutable):
            private.assert_any_call(host, "/index.html")

    def test_first_release_requires_an_empty_project(self):
        target = gate.Target("fixture-account", "fixture-token", {})
        for production, deployments in [({"id": "existing"}, []), (None, [{"id": "preview"}])]:
            with (patch.object(target, "production", return_value=production),
                  patch.object(target, "deployments", return_value=deployments)):
                with self.assertRaisesRegex(gate.GateError, "sudah memiliki deployment"):
                    target.unused()

    def test_project_read_is_pinned_to_the_new_account_target(self):
        target = gate.Target("fixture-account", "fixture-token", {})
        with patch.object(gate.common, "cloudflare", return_value={
            "name": gate.PROJECT, "subdomain": gate.HOST, "domains": [gate.HOST],
            "source": None, "production_branch": gate.BRANCH,
        }) as cloudflare:
            self.assertIsNone(target.production())
            cloudflare.assert_called_once_with("fixture-account", "fixture-token", "", project=gate.PROJECT)
            cloudflare.return_value["subdomain"] = gate.common.HOST
            with self.assertRaisesRegex(gate.GateError, "bukan target"):
                target.production()

    def test_postflight_cannot_send_service_auth_to_an_unrelated_host(self):
        for host in (gate.common.HOST, f"11111111.preview.{gate.HOST}", f"11111111.{gate.HOST}.example"):
            with patch.object(gate.common, "request") as request:
                with self.assertRaisesRegex(gate.GateError, "di luar proyek"):
                    gate.verify_private(host, "/")
                request.assert_not_called()


    def test_empty_origin_accepts_only_404_or_cloudflare_522_without_redirect(self):
        cloudflare = {"Server": "cloudflare", "CF-Ray": "sample"}
        for result in [(404, {}, b""), (522, cloudflare, b"error code: 522\n")]:
            with patch.object(gate.common, "request", return_value=result):
                gate.verify_empty_origin(gate.HOST, {})

        for result in [(522, {}, b"error code: 522"), (522, cloudflare, b"other"),
                       (302, {"Location": "https://access.example/"}, b""), (403, {}, b""),
                       (404, {"Location": "https://access.example/"}, b""), (200, {}, b"")]:
            with patch.object(gate.common, "request", return_value=result):
                with self.assertRaisesRegex(gate.GateError, "origin kosong"):
                    gate.verify_empty_origin(gate.HOST, {})

    def test_publish_uses_the_reviewed_candidate_as_upload_commit(self):
        sha = "b" * 40
        entries = {"index.html": "dummy"}
        digest = gate.common.manifest_digest(entries)
        target = Mock()
        with (patch.object(gate, "manifest", return_value=entries),
              patch.object(gate.common, "dispatch_commit", return_value="a" * 40),
              patch.dict(gate.os.environ, {"GITHUB_TOKEN": "fixture", "GT2_HOSTED_CANDIDATE": sha,
                                         "GITHUB_RUN_ID": "123", "GITHUB_RUN_ATTEMPT": "1"}),
              patch.object(gate, "authorize", return_value=gate.daily.now() + gate.timedelta(hours=1)) as authorize,
              patch.object(gate.daily, "once"), patch.object(gate, "live", return_value=target) as preflight,
              patch.object(gate.common, "github", return_value={"object": {"sha": "a" * 40}}),
              patch.object(gate, "verify_live")):
            gate.main("publish", Path("fixture"), digest)
        authorize.assert_called_once_with("fixture", sha, digest)
        preflight.assert_called_once_with("fixture", "a" * 40, entries)
        target.upload.assert_called_once_with(Path("fixture"), set(), sha, "GT2 Hosted Connected 123")


    def test_once_exempts_only_the_exact_reviewed_prewrite_job(self):
        run_id, (head, job_id) = next(iter(gate.PREWRITE_REJECTIONS.items()))
        rejected = {"id": run_id, "head_sha": head, "run_attempt": 1}
        failed = {"id": job_id, "name": gate.JOB, "conclusion": "failure"}
        for prior_run, prior_job, may_publish in [
            (rejected, failed, True),
            (rejected | {"run_attempt": 2}, failed, False),
            (rejected | {"head_sha": "0" * 40}, failed, False),
            (rejected, failed | {"id": job_id + 1}, False),
            (rejected, failed | {"conclusion": "success"}, False),
        ]:
            runs = {"total_count": 2, "workflow_runs": [prior_run, {"id": run_id + 1}]}
            jobs = {"total_count": 1, "jobs": [prior_job]}
            with patch.object(gate.common, "github", side_effect=[runs, jobs]):
                options = {"workflow": gate.WORKFLOW, "job": gate.JOB, "all_commits": True,
                           "prewrite_rejections": gate.PREWRITE_REJECTIONS}
                if may_publish:
                    gate.daily.once("fixture", "b" * 40, str(run_id + 1), **options)
                else:
                    with self.assertRaisesRegex(gate.GateError, "sudah memiliki percobaan"):
                        gate.daily.once("fixture", "b" * 40, str(run_id + 1), **options)


    def test_update_binds_predecessor_and_uses_separate_one_shot_job(self):
        target = Mock()
        with (patch.object(gate, "manifest", return_value={"index.html": "dummy"}),
              patch.object(gate.common, "manifest_digest", return_value=gate.UPDATE_MANIFEST),
              patch.object(gate.common, "dispatch_commit", return_value="a" * 40),
              patch.dict(gate.os.environ, {"GITHUB_TOKEN": "fixture", "GT2_HOSTED_CANDIDATE": gate.UPDATE_CANDIDATE,
                                         "GITHUB_RUN_ID": "123", "GITHUB_RUN_ATTEMPT": "1"}),
              patch.object(gate, "authorize", return_value=gate.daily.now() + gate.timedelta(hours=1)) as authorize,
              patch.object(gate.daily, "once") as once, patch.object(gate, "live", return_value=target),
              patch.object(gate.common, "github", return_value={"object": {"sha": "a" * 40}}),
              patch.object(gate, "predecessor_host") as previous, patch.object(gate, "verify_live") as postflight):
            gate.main("update", Path("fixture"), gate.UPDATE_MANIFEST)
        authorize.assert_called_once_with("fixture", gate.UPDATE_CANDIDATE, gate.UPDATE_MANIFEST, update=True)
        self.assertEqual(once.call_args.kwargs["job"], gate.UPDATE_JOB)
        self.assertIsNone(once.call_args.kwargs["prewrite_rejections"])
        previous.assert_called_once_with(target)
        target.unused.assert_not_called()
        target.upload.assert_called_once_with(Path("fixture"), set(gate.RETAINED_DEPLOYMENTS), gate.UPDATE_CANDIDATE, "GT2 Hosted Connected 123")
        self.assertTrue(postflight.call_args.kwargs["update"])

    def test_update_preflight_accepts_only_current_candidate_and_never_uploads(self):
        target = Mock()
        entries = {"index.html": "dummy"}
        with (patch.object(gate, "manifest", return_value=entries),
              patch.object(gate.common, "manifest_digest", return_value=gate.UPDATE_MANIFEST),
              patch.object(gate.common, "dispatch_commit", return_value="a" * 40),
              patch.dict(gate.os.environ, {"GITHUB_TOKEN": "fixture", "GT2_HOSTED_CANDIDATE": gate.PREDECESSOR_COMMIT}),
              patch.object(gate, "authorize") as authorize, patch.object(gate, "live", return_value=target) as live):
            with self.assertRaisesRegex(gate.GateError, "PR #104"):
                gate.main("update-preflight", Path("fixture"), gate.UPDATE_MANIFEST)
            live.assert_not_called()
            with patch.dict(gate.os.environ, {"GT2_HOSTED_CANDIDATE": gate.UPDATE_CANDIDATE}):
                gate.main("update-preflight", Path("fixture"), gate.UPDATE_MANIFEST)
            live.assert_called_once_with("fixture", "a" * 40, entries, update=True)
            authorize.assert_not_called()
            target.upload.assert_not_called()

    def test_predecessor_must_match_current_project_and_verified_identity(self):
        previous = {"id": gate.PREDECESSOR, "url": f"https://{gate.PREDECESSOR[:8]}.{gate.HOST}", "environment": "production",
                    "latest_stage": {"status": "success"}, "deployment_trigger": {"metadata": {
                        "branch": "main", "commit_hash": gate.PREDECESSOR_COMMIT, "commit_message": f"GT2 Hosted Connected {gate.PREDECESSOR_RUN}",
                    }}}
        service = Mock()
        retained = [{"id": identity} for identity in sorted(gate.RETAINED_DEPLOYMENTS - {gate.PREDECESSOR})]
        service.deployments.return_value = [previous, *retained]
        service.production.return_value = previous
        self.assertEqual(gate.predecessor_host(service), f"{gate.PREDECESSOR[:8]}.{gate.HOST}")
        service.production.return_value = {"id": "unrelated"}
        with self.assertRaisesRegex(gate.GateError, "bukan pendahulu"):
            gate.predecessor_host(service)
        service.production.return_value = previous
        for inventory in ([previous], [previous, retained[0]], [previous, *retained, {"id": "other"}]):
            service.deployments.return_value = inventory
            with self.assertRaisesRegex(gate.GateError, "bukan pendahulu"):
                gate.predecessor_host(service)

    def test_inventory_looks_past_the_six_expected_postflight_deployments(self):
        target = gate.Target("fixture-account", "fixture-token", {})
        with patch.object(target, "pages", return_value=[]) as pages:
            self.assertEqual(target.deployments(), [])
        pages.assert_called_once_with("/deployments?per_page=7")
