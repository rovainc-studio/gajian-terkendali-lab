"""Release the reviewed Design Integration candidate and recover the verified previous Product QC preview."""

from datetime import timedelta
import os
from pathlib import Path
import re
import secrets
import sys
from urllib.parse import urlsplit

import daily_release as daily
import release as common
from release import GateError, require

BRANCH = "product-qc-private"
ALIAS = daily.PRODUCT_QC_ALIAS
PREVIOUS_PR = 80
PREVIOUS = "f172935e-c9af-4d9c-a7f8-47f88a0c6038"
PREVIOUS_COMMIT = "8261bd56b333dc1945585968a9ec5e1c291804ec"
PREVIOUS_MANIFEST = "dee9186830fa96ae4c3daa74a7ff4ef173da28e19a1dfffc0d61fe030b7f0d8a"
PREVIOUS_RELEASE_CHECKPOINT = 7404933875
WORKFLOW = "gt2-hosted-product-qc.yml"
JOB = "Publish Product QC Preview (Design Integration)"
RELEASE_NAME = "GT2 Hosted Product QC"
DAILY_DEPLOYMENT = "ea87a9a1-0566-4290-b353-bc64841bad4c"
WILDCARD_EVIDENCE = 7350344457


class RollbackCleanupPending(GateError):
    """The prior version is verified, but the failed candidate cleanup is uncertain."""


def files(candidate, rollback, manifest):
    approved = daily.candidate_manifest(candidate)
    fallback = daily.candidate_manifest(rollback)
    require(common.manifest_digest(approved) == manifest, "Manifest kandidat berbeda dari catatan review.")
    require(common.manifest_digest(fallback) == PREVIOUS_MANIFEST, "Manifest pemulihan berbeda dari PR #80.")
    return approved, fallback


def access_paths(entries):
    return ("/", "/index.html", "/_headers", "/rute-verifikasi-gt2-tidak-ada",
            *("/" + name for name in entries if name.startswith(("assets/", "licenses/"))))


def anonymous_preview(host, entries):
    for path in access_paths(entries):
        status, headers, _ = daily.get(host, path)
        location = urlsplit(headers.get("Location", ""))
        require(status in (302, 303) and location.scheme == "https" and location.netloc == common.ACCESS_TEAM and
                location.path == f"/cdn-cgi/access/login/{host}", f"Access belum terbukti pada {host}{path}.")


def verified_version(host, auth, entries):
    anonymous_preview(host, entries)
    daily.verify_files(host, auth, entries)


def aliases(item):
    return {value.removeprefix("https://") for value in item.get("aliases") or []}


class Target(daily.Target):
    branch = BRANCH
    alias = ALIAS

    def reference(self, previews):
        super().reference(previews)
        siblings = [item for item in previews if daily.owns(item, daily.ALIAS)]
        require(len(siblings) == 1 and siblings[0].get("id") == DAILY_DEPLOYMENT and
                siblings[0].get("environment") == "preview" and
                daily.deployment_info(siblings[0]).get("branch") == daily.BRANCH and
                (siblings[0].get("latest_stage") or {}).get("status") == "success",
                "Acuan Hosted Daily berubah.")
        return daily.deployment_host(siblings[0])

    def qc_holder(self, previews, expected):
        holders = [item for item in previews if daily.owns(item, ALIAS)]
        require(len(holders) == 1 and holders[0].get("id") == expected and aliases(holders[0]) == {ALIAS},
                "Pemegang alias Product QC berubah atau berbagi alias lain.")
        return holders[0]

    def verified_deployment(self, item, deployment_id, commit, *, message=None):
        stage = item.get("latest_stage") or {}
        metadata = daily.deployment_info(item)
        require(item.get("id") == deployment_id and item.get("environment") == "preview" and
                stage.get("status") == "success" and metadata.get("branch") == BRANCH and
                metadata.get("commit_hash") == commit and
                (message is None or metadata.get("commit_message") == message),
                "Identitas versi Product QC tidak cocok dengan rilis yang direview.")
        return daily.deployment_host(item)

    def previous_host(self):
        previous = self.pages(f"/deployments/{PREVIOUS}")
        return self.verified_deployment(previous, PREVIOUS, PREVIOUS_COMMIT)

    def preflight(self, commit, entries, fallback):
        self.stable(daily.STABLE_ASSET)
        previews = self.previews()
        previous = self.qc_holder(previews, PREVIOUS)
        old_host = self.previous_host()
        require(self.verified_deployment(previous, PREVIOUS, PREVIOUS_COMMIT) == old_host,
                "Daftar deployment dan detail versi sebelumnya berbeda.")
        require(not any(daily.deployment_info(item).get("branch") == BRANCH and
                        daily.deployment_info(item).get("commit_hash") == commit for item in previews),
                "Kandidat sudah tercatat pada cabang Product QC.")
        verified_version(ALIAS, self.auth, fallback)
        verified_version(old_host, self.auth, fallback)
        daily_host = self.reference(previews)
        daily.old_preview(self.auth)
        for host in (daily.ALIAS, daily_host):
            index = daily.verified_asset(host, "/", self.auth, verify_headers=True)
            assets = re.findall(rb'"(/assets/index-[A-Za-z0-9_-]+\.(?:css|js))"', index)
            require(len(assets) == 2, "Aset Hosted Daily tidak dapat dikenali.")
            for asset in assets:
                daily.verified_asset(host, asset.decode("ascii"), self.auth, verify_headers=True)
        wildcard_host = f"{secrets.token_hex(4)}.{common.HOST}"
        require(not any(wildcard_host == urlsplit(item.get("url") or "").netloc or daily.owns(item, wildcard_host)
                        for item in previews), "Hostname probe wildcard bertabrakan dengan preview.")
        anonymous_preview(ALIAS, entries)
        anonymous_preview(wildcard_host, entries)
        print(f"Direct Upload, versi aktif {PREVIOUS} ({old_host}), pemulihan PR #80, Access wildcard, "
              "Service Auth, produksi dan Hosted Daily terverifikasi.", flush=True)
        return previews


def check_sources(token, workflow_sha):
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == workflow_sha,
            "Main berubah sejak dispatch.")
    pr = common.github(token, f"/pulls/{PREVIOUS_PR}")
    require(pr["merged"] is True and pr["merge_commit_sha"] == PREVIOUS_COMMIT and pr["base"]["ref"] == "main",
            f"Provenans PR #{PREVIOUS_PR} berubah.")
    daily.cost_sources(token, {"freePlanEvidence": daily.FREE_PLAN, "githubBudgetEvidence": daily.GITHUB_BUDGET})
    daily.owner_source(token, WILDCARD_EVIDENCE, (f"*.{common.HOST}", "blank Path (all paths)"))
    print("Bukti Free plan dan GitHub Usage blocked masih dalam jendela kebijakan. "
          "Kapasitas Direct Upload tetap tidak diketahui.", flush=True)


def input_id(name):
    value = os.environ.get(name)
    require(common.matches(r"[1-9][0-9]*", value), f"ID bukti {name} diperlukan.")
    return int(value)


def approval(token, workflow_sha, manifest):
    workflow_pr = input_id("GT2_QC_WORKFLOW_PR")
    owner = daily.owner_comment(token, input_id("GT2_QC_AUTHORIZATION"))
    authorization = daily.record(owner, "GT2 Hosted Product QC versioned authorization")
    expected = {
        "project": common.PROJECT, "branch": BRANCH, "sourcePR": workflow_pr, "candidate": workflow_sha,
        "manifestSha256": manifest, "previousDeployment": PREVIOUS, "rollbackCommit": PREVIOUS_COMMIT,
        "rollbackManifest": PREVIOUS_MANIFEST, "candidatePosts": 1, "rollbackPosts": 1,
        "removeFailedCandidate": True,
    }
    require(owner["id"] > PREVIOUS_RELEASE_CHECKPOINT and authorization == expected and
            type(authorization["candidatePosts"]) is int and type(authorization["rollbackPosts"]) is int and
            authorization["removeFailedCandidate"] is True, "Lingkup otorisasi Product QC tidak sesuai.")
    review_id = input_id("GT2_QC_WORKFLOW_REVIEW")
    note = daily.issue_comment(token, workflow_pr, review_id)
    require(daily.is_owner(note) or note.get("author_association") in ("OWNER", "MEMBER", "COLLABORATOR"),
            "Sumber catatan review workflow tidak tepercaya.")
    reviewed = daily.record(note, "GT2 Hosted Product QC independent review pass")
    pr = common.github(token, f"/pulls/{workflow_pr}")
    merge = common.github(token, f"/git/commits/{workflow_sha}")
    head = common.github(token, f"/git/commits/{pr['head']['sha']}")
    require(pr["merged"] is True and pr["merge_commit_sha"] == workflow_sha and pr["base"]["ref"] == "main" and
            pr["head"]["repo"]["full_name"] == common.REPO and merge["message"].startswith("[CF-Pages-Skip]") and
            reviewed == {"reviewedHead": pr["head"]["sha"], "reviewedBase": merge["parents"][0]["sha"],
                         "candidateManifest": manifest, "previousDeployment": PREVIOUS,
                         "rollbackManifest": PREVIOUS_MANIFEST} and
            [parent["sha"] for parent in merge["parents"]] == [reviewed["reviewedBase"], reviewed["reviewedHead"]] and
            merge["tree"]["sha"] == head["tree"]["sha"],
            "Merge workflow, kandidat, atau penarikan tidak cocok dengan review.")
    reviewed_at = daily.timestamp(note["created_at"])
    require(reviewed_at <= daily.now(), "Waktu review belum berlaku.")
    return reviewed_at + timedelta(hours=24)


def live_preflight(token, workflow_sha, entries, fallback):
    check_sources(token, workflow_sha)
    service = Target(*common.pages_credentials(), common.access_credentials())
    previews = service.preflight(workflow_sha, entries, fallback)
    pages_expiry = service.pages_expiry()
    print(f"Token Pages aktif hingga {pages_expiry.isoformat()}.", flush=True)
    evidence = os.environ.get("GT2_QC_ACCESS_WINDOW")
    try:
        access_expiry = service.access_expiry(token, input_id("GT2_QC_ACCESS_WINDOW") if evidence else None)
    except GateError:
        if not evidence:
            client_id = service.auth["CF-Access-Client-Id"]
            print(f"Fingerprint SHA-256 Client ID: {common.hash_bytes(client_id.encode('utf-8'))}", flush=True)
        raise
    deadline = min(pages_expiry, access_expiry)
    require(deadline >= daily.now() + daily.WINDOW, "Jendela kredensial tidak cukup untuk upload dan penarikan.")
    print(f"Service Auth aktif dengan batas konservatif {access_expiry.isoformat()}.", flush=True)
    return service, previews, deadline


def remove_failed_candidate(service, deployment_id, commit, message):
    require(common.matches(common.ID, deployment_id) and deployment_id != PREVIOUS,
            "Identitas kandidat yang akan dibuang tidak sah.")
    path = f"/deployments/{deployment_id}"
    failed = service.pages(path, allow_missing=True)
    if failed is None:
        return
    metadata = daily.deployment_info(failed)
    require(failed.get("id") == deployment_id and failed.get("environment") == "preview" and not aliases(failed) and
            metadata.get("branch") == BRANCH and metadata.get("commit_hash") == commit and
            metadata.get("commit_message") == message, "Deployment kandidat tidak aman untuk dibuang.")
    service.pages(path + "?force=false", "DELETE")
    require(service.pages(path, allow_missing=True) is None, "Kandidat gagal masih tersedia.")


def verify_live(service, expected, commit, entries, *, message=None):
    previews = service.previews()
    deployment = service.qc_holder(previews, expected)
    host = service.verified_deployment(deployment, expected, commit, message=message)
    verified_version(ALIAS, service.auth, entries)
    verified_version(host, service.auth, entries)
    service.reference(service.previews())
    service.stable(daily.STABLE_ASSET)
    service.qc_holder(service.previews(), expected)
    return host


def recover(service, failed, path, fallback, run, commit):
    failed_id = failed["id"]
    require(common.matches(common.ID, failed_id) and failed_id != PREVIOUS,
            "Identitas kandidat gagal tidak sah.")
    current = service.previews()
    service.reference(current)
    service.production()
    holders = [item.get("id") for item in current if daily.owns(item, ALIAS)]
    require(holders in ([PREVIOUS], [failed_id]), "Alias QC berubah; pemulihan otomatis ditahan.")
    verified_version(service.previous_host(), service.auth, fallback)
    release_message = f"{RELEASE_NAME} {run}"
    restored_id = PREVIOUS
    restored_message = None
    if holders == [failed_id]:
        current = service.previews()
        service.production()
        service.reference(current)
        failed_holder = service.qc_holder(current, failed_id)
        metadata = daily.deployment_info(failed_holder)
        require(failed_holder.get("environment") == "preview" and metadata.get("branch") == BRANCH and
                metadata.get("commit_hash") == commit and metadata.get("commit_message") == release_message,
                "Identitas kandidat pemegang alias berubah sebelum pemulihan.")
        restored_message = f"{RELEASE_NAME} rollback {run}"
        restored = service.upload(path, {item["id"] for item in current}, PREVIOUS_COMMIT, restored_message)
        restored_id = restored["id"]
        require(restored_id not in {item["id"] for item in current}, "ID pemulihan sudah ada sebelum upload.")
    verify_live(service, restored_id, PREVIOUS_COMMIT, fallback, message=restored_message)
    print(f"Versi PR #80 terverifikasi kembali di alias QC. Deployment aktif {restored_id}.", flush=True)
    try:
        remove_failed_candidate(service, failed_id, commit, release_message)
    except daily.MUTATION_ERRORS:
        raise RollbackCleanupPending("Versi PR #80 terverifikasi. Status pembersihan kandidat belum pasti.") from None


def verify_publish_job(token, run):
    response = common.github(token, f"/actions/runs/{run}/attempts/1/jobs?per_page=100")
    jobs = response["jobs"]
    require(response["total_count"] == len(jobs) < 100 and
            sum(job["name"] == JOB and job.get("status") == "in_progress" for job in jobs) == 1,
            "Identitas job publish Design Integration tidak dapat dikonfirmasi.")


def publish(token, workflow_sha, manifest, candidate, rollback, entries, fallback):
    cutoff = approval(token, workflow_sha, manifest)
    run = os.environ.get("GITHUB_RUN_ID")
    require(common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
            "Publikasi memerlukan dispatch baru.")
    verify_publish_job(token, run)
    daily.once(token, workflow_sha, run, workflow=WORKFLOW, job=JOB, all_commits=True)
    service, previews, deadline = live_preflight(token, workflow_sha, entries, fallback)
    require(daily.now() + daily.WINDOW <= min(deadline, cutoff), "Jendela review atau kredensial tidak cukup.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == workflow_sha, "Main berubah saat preflight.")
    service.production()
    current = service.previews()
    service.reference(current)
    service.qc_holder(current, PREVIOUS)
    require({item["id"] for item in current} == {item["id"] for item in previews}, "Daftar deployment berubah saat preflight.")
    message = f"{RELEASE_NAME} {run}"
    deployed = service.upload(candidate, {item["id"] for item in current}, workflow_sha, message)
    try:
        host = verify_live(service, deployed["id"], workflow_sha, entries, message=message)
        verified_version(service.previous_host(), service.auth, fallback)
    except daily.MUTATION_ERRORS as error:
        print(f"Verifikasi kandidat gagal: {error}" if isinstance(error, GateError) else "Verifikasi kandidat gagal.", flush=True)
        try:
            recover(service, deployed, rollback, fallback, run, workflow_sha)
        except RollbackCleanupPending:
            raise
        except daily.MUTATION_ERRORS:
            raise GateError("Pemulihan belum terverifikasi. Periksa Pages sebelum tindakan lain; jangan ulangi dispatch.") from None
        raise GateError("Publikasi gagal. Versi PR #80 telah terverifikasi kembali.") from None
    print(f"Product QC privat terverifikasi. Deployment {deployed['id']}, https://{host}/, https://{ALIAS}/.")


def main(action, candidate, rollback):
    require(action in {"prepare", "preflight", "publish"}, "Mode Product QC tidak sah.")
    workflow_sha = common.dispatch_commit()
    manifest = os.environ.get("GT2_QC_CANDIDATE_MANIFEST")
    require(common.matches(r"[a-f0-9]{64}", manifest), "SHA-256 manifest kandidat diperlukan.")
    entries, fallback = files(candidate, rollback, manifest)
    if action == "prepare":
        print(f"Kandidat {workflow_sha}: {manifest}. Pemulihan PR #{PREVIOUS_PR}: {PREVIOUS_MANIFEST}.")
        return
    token = os.environ.get("GITHUB_TOKEN")
    require(token, "Token GitHub Actions diperlukan.")
    if action == "preflight":
        live_preflight(token, workflow_sha, entries, fallback)
    else:
        publish(token, workflow_sha, manifest, candidate, rollback, entries, fallback)

if __name__ == "__main__":
    try:
        action, candidate_arg, rollback_arg = sys.argv[1:]
        main(action, Path(candidate_arg), Path(rollback_arg))
    except daily.MUTATION_ERRORS as error:
        print(str(error) if isinstance(error, GateError) else "Input gate atau hasil verifikasi tidak sah.", file=sys.stderr)
        sys.exit(1)
