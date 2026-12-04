from datetime import timedelta
import os
from pathlib import Path
import unittest
from unittest.mock import patch

import product_qc_release as qc


NEW_ID = "11112222-1111-2222-3333-111122223333"
ROLLBACK_ID = "44445555-4444-5555-6666-444455556666"
RUN = "123"
MESSAGE = f"{qc.RELEASE_NAME} {RUN}"
CANDIDATE = Path("candidate")
ROLLBACK = Path("rollback")
COMMIT = "a" * 40
MANIFEST = "b" * 64
SOURCE_PR = 100
NEW_BYTES = {"index.html": "new"}
OLD_BYTES = {"index.html": "old"}


def deployment(identity, commit, *, alias=True, message="prior", status="success"):
    return {
        "id": identity, "environment": "preview", "url": f"https://{identity[:8]}.{qc.common.HOST}",
        "aliases": [f"https://{qc.ALIAS}"] if alias else [],
        "latest_stage": {"name": "deploy", "status": status},
        "deployment_trigger": {"metadata": {"branch": qc.BRANCH, "commit_hash": commit, "commit_message": message}},
    }


class MockPages(qc.Target):
    def __init__(self, *, bad_candidate=False, bad_rollback=False, lost_post=False, stale_alias=False, denied_delete=False):
        super().__init__("account", "token", {})
        self.items = {qc.PREVIOUS: deployment(qc.PREVIOUS, qc.PREVIOUS_COMMIT)}
        self.posts = []
        self.deletes = []
        self.bad_candidate = bad_candidate
        self.bad_rollback = bad_rollback
        self.lost_post = lost_post
        self.stale_alias = stale_alias
        self.denied_delete = denied_delete

    def previews(self):
        return list(self.items.values())

    def reference(self, previews):
        pass  # Separately tested by the existing Daily gate.

    def production(self):
        pass

    def stable(self, asset):
        self.production()

    def pages(self, path="", method="GET", allow_missing=False):
        identity = path.split("/deployments/")[1].split("?")[0]
        if method == "DELETE":
            if self.denied_delete:
                raise qc.GateError("DELETE ditolak")
            if path.endswith("?force=false") and not self.items[identity]["aliases"]:
                self.deletes.append(identity)
                del self.items[identity]
            return
        return self.items.get(identity)

    def upload(self, directory, baseline, commit, message):
        self.posts.append((directory, commit, message))
        identity = NEW_ID if directory == CANDIDATE else ROLLBACK_ID
        item = deployment(identity, commit, alias=not self.stale_alias, message=message,
                          status="failure" if self.stale_alias else "success")
        if not self.stale_alias:
            for prior in self.items.values():
                prior["aliases"] = []
        self.items[identity] = item
        if self.lost_post:
            raise qc.GateError("Hasil upload belum pasti.")
        return item

    def verify(self, host, _auth, entries):
        route = next(item for item in self.items.values()
                     if qc.daily.owns(item, host) or item["url"] == f"https://{host}")
        identity = route["id"]
        if (identity == NEW_ID and self.bad_candidate) or (identity == ROLLBACK_ID and self.bad_rollback):
            raise qc.GateError("Hash tidak cocok.")
        expected = NEW_BYTES if identity == NEW_ID else OLD_BYTES
        if entries != expected:
            raise qc.GateError("Byte yang salah untuk versi aktif.")


class ProductQCRelease(unittest.TestCase):
    def test_both_manifests_are_pinned(self):
        for index, error in enumerate(("catatan review", "PR #80")):
            hashes = [MANIFEST, qc.PREVIOUS_MANIFEST]
            hashes[index] = "wrong"
            with (self.subTest(error=error),
                  patch.object(qc.daily, "candidate_manifest", side_effect=[NEW_BYTES, OLD_BYTES]),
                  patch.object(qc.common, "manifest_digest", side_effect=hashes)):
                with self.assertRaisesRegex(qc.GateError, error):
                    qc.files(CANDIDATE, ROLLBACK, MANIFEST)

    def test_direct_upload_uses_only_the_qc_target_and_artifact_commit(self):
        service = qc.Target("account", "token", {})
        with (patch.object(qc.daily.wrangler, "verify_cli"),
              patch.object(qc.daily.subprocess, "run") as invoke,
              patch.object(service, "observe", return_value={}) as observe,
              patch.dict(os.environ, {"PATH": "/usr/bin"})):
            service.upload(CANDIDATE, {"known"}, COMMIT, MESSAGE)
        arguments = invoke.call_args.args[0]
        for flag, value in {"--branch": "product-qc-private", "--project-name": "gt2-native-alpha",
                            "--commit-hash": COMMIT}.items():
            self.assertEqual(arguments[arguments.index(flag) + 1], value)
        self.assertNotIn("CF-Access-Client-Secret", invoke.call_args.kwargs["env"])
        invoke.assert_called_once()
        observe.assert_called_once()

    def test_prior_alias_cannot_be_empty_moved_or_shared(self):
        service = MockPages()
        prior = service.items[qc.PREVIOUS]
        shared = {**prior, "aliases": [qc.ALIAS, qc.daily.ALIAS]}
        unexpected = deployment(NEW_ID, COMMIT)
        for previews in ([], [shared], [unexpected], [prior, unexpected]):
            with self.subTest(previews=previews):
                with self.assertRaisesRegex(qc.GateError, "Pemegang alias"):
                    service.qc_holder(previews, qc.PREVIOUS)
        self.assertIs(service.qc_holder([prior], qc.PREVIOUS), prior)

    def test_previous_identity_and_manifest_are_required_in_live_preflight(self):
        service = MockPages()
        detail = service.items[qc.PREVIOUS]
        detail["deployment_trigger"]["metadata"]["commit_hash"] = COMMIT
        with self.assertRaisesRegex(qc.GateError, "Identitas versi"):
            service.preflight(COMMIT, NEW_BYTES, OLD_BYTES)

        detail["deployment_trigger"]["metadata"]["commit_hash"] = qc.PREVIOUS_COMMIT
        with patch.object(qc, "verified_version", side_effect=qc.GateError("Hash lama salah")) as verify:
            with self.assertRaisesRegex(qc.GateError, "Hash lama"):
                service.preflight(COMMIT, NEW_BYTES, OLD_BYTES)
        verify.assert_called_once_with(qc.ALIAS, {}, OLD_BYTES)
        self.assertEqual(service.posts, [])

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

    def test_publish_requires_fresh_owner_scope_before_provider_access(self):
        with (patch.dict(os.environ, {"GT2_QC_AUTHORIZATION": "7404878524", "GT2_QC_WORKFLOW_PR": str(SOURCE_PR)}),
              patch.object(qc.daily, "owner_comment", return_value={
                  "id": 7404878524, "body": 'GT2 Hosted Product QC authorization\n```json\n{}\n```',
              }),
              patch.object(qc, "live_preflight") as provider):
            with self.assertRaisesRegex(qc.GateError, "format|Lingkup"):
                qc.publish("token", COMMIT, MANIFEST, CANDIDATE, ROLLBACK, NEW_BYTES, OLD_BYTES)
        provider.assert_not_called()

    def test_approval_binds_owner_and_review_to_both_versions(self):
        authorization = {
            "project": qc.common.PROJECT, "branch": qc.BRANCH, "sourcePR": SOURCE_PR,
            "candidate": COMMIT, "manifestSha256": MANIFEST, "previousDeployment": qc.PREVIOUS,
            "rollbackCommit": qc.PREVIOUS_COMMIT, "rollbackManifest": qc.PREVIOUS_MANIFEST,
            "candidatePosts": 1, "rollbackPosts": 1, "removeFailedCandidate": True,
        }
        review = {"reviewedHead": "head", "reviewedBase": "base", "candidateManifest": MANIFEST,
                  "previousDeployment": qc.PREVIOUS, "rollbackManifest": qc.PREVIOUS_MANIFEST}
        reviewed_at = qc.daily.now() - timedelta(minutes=1)
        note = {"author_association": "COLLABORATOR", "created_at": reviewed_at.isoformat()}
        commit = {"message": "[CF-Pages-Skip] versioned gate", "parents": [{"sha": "base"}, {"sha": "head"}],
                  "tree": {"sha": "reviewed-tree"}}
        pr = {"merged": True, "merge_commit_sha": COMMIT, "base": {"ref": "main"},
              "head": {"sha": "head", "repo": {"full_name": qc.common.REPO}}}
        inputs = {"GT2_QC_AUTHORIZATION": "7407000001", "GT2_QC_WORKFLOW_REVIEW": "7407000002", "GT2_QC_WORKFLOW_PR": str(SOURCE_PR)}
        with (patch.dict(os.environ, inputs),
              patch.object(qc.daily, "owner_comment", return_value={"id": 7407000001}),
              patch.object(qc.daily, "issue_comment", return_value=note),
              patch.object(qc.common, "github", side_effect=[pr, commit, {"tree": commit["tree"]}]),
              patch.object(qc.daily, "record", side_effect=[authorization, review])):
            self.assertEqual(qc.approval("token", COMMIT, MANIFEST), reviewed_at + timedelta(hours=24))
        with (patch.dict(os.environ, inputs),
              patch.object(qc.daily, "owner_comment", return_value={"id": 7407000001}),
              patch.object(qc.daily, "issue_comment", return_value=note),
              patch.object(qc.common, "github", side_effect=[pr, commit, {"tree": {"sha": "different"}}]),
              patch.object(qc.daily, "record", side_effect=[authorization, review])):
            with self.assertRaisesRegex(qc.GateError, "Merge workflow"):
                qc.approval("token", COMMIT, MANIFEST)
        with (patch.dict(os.environ, inputs),
              patch.object(qc.daily, "owner_comment", return_value={"id": 7407000001}),
              patch.object(qc.daily, "record", return_value={**authorization, "previousDeployment": NEW_ID})):
            with self.assertRaisesRegex(qc.GateError, "Lingkup otorisasi"):
                qc.approval("token", COMMIT, MANIFEST)

    def publish_through_fixture(self, service):
        deadline = qc.daily.now() + timedelta(hours=1)
        with (patch.object(qc, "approval", return_value=deadline),
              patch.object(qc, "verify_publish_job"),
              patch.object(qc.daily, "once"),
              patch.object(qc.common, "github", return_value={"object": {"sha": COMMIT}}),
              patch.object(qc, "verified_version", side_effect=service.verify),
              patch.object(qc, "live_preflight", return_value=(service, service.previews(), deadline)),
              patch.dict(os.environ, {"GITHUB_RUN_ID": RUN, "GITHUB_RUN_ATTEMPT": "1"})):
            qc.publish("token", COMMIT, MANIFEST, CANDIDATE, ROLLBACK, NEW_BYTES, OLD_BYTES)

    def test_success_verifies_candidate_and_keeps_previous_immutable(self):
        service = MockPages()
        self.publish_through_fixture(service)
        self.assertEqual(service.posts, [(CANDIDATE, COMMIT, MESSAGE)])
        self.assertEqual(service.deletes, [])
        self.assertEqual(service.qc_holder(service.previews(), NEW_ID)["id"], NEW_ID)
        self.assertIn(qc.PREVIOUS, service.items)

    def test_failure_restores_pr80_and_only_then_deletes_exact_candidate(self):
        service = MockPages(bad_candidate=True)
        with self.assertRaisesRegex(qc.GateError, "PR #80 telah terverifikasi kembali"):
            self.publish_through_fixture(service)
        self.assertEqual(service.posts, [(CANDIDATE, COMMIT, MESSAGE),
                                        (ROLLBACK, qc.PREVIOUS_COMMIT, f"{qc.RELEASE_NAME} rollback {RUN}")])
        self.assertEqual(service.deletes, [NEW_ID])
        self.assertEqual(service.qc_holder(service.previews(), ROLLBACK_ID)["id"], ROLLBACK_ID)
        self.assertIn(qc.PREVIOUS, service.items)

    def test_alternate_alias_or_failed_rollback_never_triggers_cleanup(self):
        changed = MockPages()
        changed.items[qc.PREVIOUS]["aliases"] = []
        changed.items[ROLLBACK_ID] = deployment(ROLLBACK_ID, qc.PREVIOUS_COMMIT)
        with self.assertRaisesRegex(qc.GateError, "Alias QC berubah"):
            qc.recover(changed, {"id": NEW_ID}, ROLLBACK, OLD_BYTES, RUN, COMMIT)
        self.assertEqual(changed.posts, [])
        self.assertEqual(changed.deletes, [])

        rejected = MockPages(bad_candidate=True, bad_rollback=True)
        with self.assertRaisesRegex(qc.GateError, "Pemulihan belum terverifikasi"):
            self.publish_through_fixture(rejected)
        self.assertEqual(len(rejected.posts), 2)
        self.assertEqual(rejected.deletes, [])

    def test_failure_before_alias_move_keeps_verified_old_version_without_rollback_post(self):
        service = MockPages(stale_alias=True)
        with self.assertRaisesRegex(qc.GateError, "PR #80 telah terverifikasi kembali"):
            self.publish_through_fixture(service)
        self.assertEqual(service.posts, [(CANDIDATE, COMMIT, MESSAGE)])
        self.assertEqual(service.deletes, [NEW_ID])
        self.assertEqual(service.qc_holder(service.previews(), qc.PREVIOUS)["id"], qc.PREVIOUS)

    def test_cleanup_denied_reports_verified_prior_version_without_another_post(self):
        service = MockPages(bad_candidate=True, denied_delete=True)
        with self.assertRaisesRegex(qc.RollbackCleanupPending, "PR #80 terverifikasi"):
            self.publish_through_fixture(service)
        self.assertEqual(len(service.posts), 2)
        self.assertEqual(service.deletes, [])
        self.assertEqual(service.qc_holder(service.previews(), ROLLBACK_ID)["id"], ROLLBACK_ID)

    def test_read_only_mode_does_not_call_publish(self):
        with (patch.object(qc, "files", return_value=(NEW_BYTES, OLD_BYTES)),
              patch.object(qc.common, "dispatch_commit", return_value=COMMIT),
              patch.object(qc, "live_preflight") as preflight,
              patch.object(qc, "publish") as publish,
              patch.dict(os.environ, {"GITHUB_TOKEN": "dummy", "GT2_QC_CANDIDATE_MANIFEST": MANIFEST})):
            qc.main("preflight", CANDIDATE, ROLLBACK)
        preflight.assert_called_once_with("dummy", COMMIT, NEW_BYTES, OLD_BYTES)
        publish.assert_not_called()

    def test_uncertain_post_never_triggers_retry_or_cleanup(self):
        service = MockPages(lost_post=True)
        with self.assertRaisesRegex(qc.GateError, "Hasil upload belum pasti"):
            self.publish_through_fixture(service)
        self.assertEqual(len(service.posts), 1)
        self.assertEqual(service.deletes, [])

    def test_failed_candidate_must_still_be_exact_and_have_no_aliases(self):
        service = MockPages()
        service.items[NEW_ID] = deployment(NEW_ID, COMMIT, alias=False, message="another release")
        with self.assertRaisesRegex(qc.GateError, "tidak aman"):
            qc.remove_failed_candidate(service, NEW_ID, COMMIT, MESSAGE)
        service.items[NEW_ID] = deployment(NEW_ID, COMMIT, message=MESSAGE)
        with self.assertRaisesRegex(qc.GateError, "tidak aman"):
            qc.remove_failed_candidate(service, NEW_ID, COMMIT, MESSAGE)
        self.assertEqual(service.deletes, [])

    def test_publish_job_name_must_match_the_current_actions_job(self):
        with patch.object(qc.common, "github", return_value={
            "total_count": 1, "jobs": [{"name": qc.JOB, "status": "in_progress"}],
        }):
            qc.verify_publish_job("token", RUN)
        for name, status in (("Publish Product QC Preview (PR", "in_progress"), (qc.JOB, "completed")):
            with (self.subTest(name=name, status=status),
                  patch.object(qc.common, "github", return_value={
                      "total_count": 1, "jobs": [{"name": name, "status": status}],
                  })):
                with self.assertRaisesRegex(qc.GateError, "Identitas job publish"):
                    qc.verify_publish_job("token", RUN)

    def test_attempt_guard_skips_pr80_but_counts_design_integration_across_workflow_commits(self):
        def get(_token, path):
            if path.startswith("/actions/workflows/"):
                self.assertNotIn("head_sha", path)
                return {"total_count": 3, "workflow_runs": [{"id": 10}, {"id": 20}, {"id": 30}]}
            self.assertIn("/attempts/1/jobs", path)
            name = qc.JOB if "/20/" in path else "Publish Product QC Preview (PR #80)"
            return {"total_count": 1, "jobs": [{"name": name, "conclusion": "failure"}]}

        with patch.object(qc.common, "github", side_effect=get):
            with self.assertRaisesRegex(qc.GateError, "percobaan publish"):
                qc.daily.once("token", "workflow-sha", "30", workflow=qc.WORKFLOW, job=qc.JOB, all_commits=True)


if __name__ == "__main__":
    unittest.main()
