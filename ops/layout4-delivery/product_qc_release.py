"""Release the immutable PR #77 fixture to its dedicated Pages preview."""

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
CANDIDATE = "830b410677a1ee2d3c48ea70adc4eb7f0f999a42"
MANIFEST = "1f17ef7ee50100b95e8ea4c226c2d4f0ff50bf9790cae82c4dcba66bab41d252"
SOURCE_PR = 77
WORKFLOW = "gt2-hosted-product-qc.yml"
JOB = "Publish Product QC Preview"
RELEASE_NAME = "GT2 Hosted Product QC"
DAILY_DEPLOYMENT = "ea87a9a1-0566-4290-b353-bc64841bad4c"
WILDCARD_EVIDENCE = 7350344457


def files(candidate):
    entries = daily.candidate_manifest(candidate)
    require(common.manifest_digest(entries) == MANIFEST, "Manifest kandidat berbeda dari PR #77.")
    return entries


def access_paths(entries):
    return ("/", "/index.html", "/_headers", "/rute-verifikasi-gt2-tidak-ada",
            *("/" + name for name in entries if name.startswith(("assets/", "licenses/"))))


def anonymous_preview(host, entries):
    for path in access_paths(entries):
        status, headers, _ = daily.get(host, path)
        location = urlsplit(headers.get("Location", ""))
        require(status in (302, 303) and location.scheme == "https" and location.netloc == common.ACCESS_TEAM and
                location.path == f"/cdn-cgi/access/login/{host}", f"Access belum terbukti pada {host}{path}.")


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

    def assert_empty(self, previews):
        require(not any(daily.owns(item, ALIAS) or daily.deployment_info(item).get("branch") == BRANCH
                        for item in previews), "Cabang atau alias Product QC sudah terpakai.")

    def preflight(self, entries):
        self.stable(daily.STABLE_ASSET)
        previews = self.previews()
        self.assert_empty(previews)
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
        print("Direct Upload, alias QC kosong, Access anonim pada alias dan probe wildcard, serta Service Auth "
              "pada produksi dan preview yang ada lulus.", flush=True)
        return previews


def check_sources(token, workflow_sha):
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == workflow_sha,
            "Main berubah sejak dispatch.")
    pr = common.github(token, f"/pulls/{SOURCE_PR}")
    require(pr["merged"] is True and pr["merge_commit_sha"] == CANDIDATE and pr["base"]["ref"] == "main",
            "Provenans kandidat PR #77 berubah.")
    daily.cost_sources(token, {"freePlanEvidence": daily.FREE_PLAN, "githubBudgetEvidence": daily.GITHUB_BUDGET})
    daily.owner_source(token, WILDCARD_EVIDENCE, (f"*.{common.HOST}", "blank Path (all paths)"))
    print("Bukti Free plan dan GitHub Usage blocked masih dalam jendela kebijakan. "
          "Kapasitas Direct Upload tetap tidak diketahui.", flush=True)


def input_id(name):
    value = os.environ.get(name)
    require(common.matches(r"[1-9][0-9]*", value), f"ID bukti {name} diperlukan.")
    return int(value)


def approval(token, workflow_sha, withdrawal):
    owner = daily.owner_comment(token, input_id("GT2_QC_AUTHORIZATION"))
    authorization = daily.record(owner, "GT2 Hosted Product QC authorization")
    expected = {
        "project": common.PROJECT, "branch": BRANCH, "sourcePR": SOURCE_PR, "candidate": CANDIDATE,
        "manifestSha256": MANIFEST, "candidatePosts": 1, "withdrawalPosts": 1,
    }
    require(authorization == expected, "Lingkup otorisasi Product QC tidak sesuai.")
    review_id = input_id("GT2_QC_WORKFLOW_REVIEW")
    workflow_pr = input_id("GT2_QC_WORKFLOW_PR")
    note = daily.issue_comment(token, workflow_pr, review_id)
    require(daily.is_owner(note) or note.get("author_association") in ("OWNER", "MEMBER", "COLLABORATOR"),
            "Sumber catatan review workflow tidak tepercaya.")
    reviewed = daily.record(note, "GT2 Hosted Product QC independent review pass")
    pr = common.github(token, f"/pulls/{workflow_pr}")
    merge = common.github(token, f"/git/commits/{workflow_sha}")
    require(pr["merged"] is True and pr["merge_commit_sha"] == workflow_sha and pr["base"]["ref"] == "main" and
            pr["head"]["repo"]["full_name"] == common.REPO and merge["message"].startswith("[CF-Pages-Skip]") and
            reviewed == {"reviewedHead": pr["head"]["sha"], "reviewedBase": merge["parents"][0]["sha"],
                         "candidateManifest": MANIFEST, "withdrawalManifest": common.manifest_digest(withdrawal)} and
            [parent["sha"] for parent in merge["parents"]] == [reviewed["reviewedBase"], reviewed["reviewedHead"]],
            "Merge workflow, kandidat, atau penarikan tidak cocok dengan review.")
    reviewed_at = daily.timestamp(note["created_at"])
    require(reviewed_at <= daily.now(), "Waktu review belum berlaku.")
    return reviewed_at + timedelta(hours=24)


def live_preflight(token, workflow_sha, entries):
    check_sources(token, workflow_sha)
    service = Target(*common.pages_credentials(), common.access_credentials())
    previews = service.preflight(entries)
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


def publish(token, workflow_sha, candidate, withdrawal, entries):
    fallback = common.manifest(withdrawal, withdrawal=True)
    require(not any(item.is_dir() for item in withdrawal.iterdir()), "Penarikan Product QC harus statis.")
    cutoff = approval(token, workflow_sha, fallback)
    run = os.environ.get("GITHUB_RUN_ID")
    require(common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
            "Publikasi memerlukan dispatch baru.")
    daily.once(token, workflow_sha, run, workflow=WORKFLOW, job=JOB, all_commits=True)
    service, previews, deadline = live_preflight(token, workflow_sha, entries)
    require(daily.now() + daily.WINDOW <= min(deadline, cutoff), "Jendela review atau kredensial tidak cukup.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == workflow_sha, "Main berubah saat preflight.")
    deployed = service.upload(candidate, {item["id"] for item in previews}, CANDIDATE, f"{RELEASE_NAME} {run}")
    status = (deployed.get("latest_stage") or {}).get("status")
    require(status not in ("failure", "canceled") or daily.owns(deployed, ALIAS),
            "Cloudflare menolak kandidat sebelum alias berpindah.")
    try:
        require(status == "success" and daily.owns(deployed, ALIAS), "Alias QC belum mengarah ke kandidat sukses.")
        daily.verify_files(ALIAS, service.auth, entries)
        daily.verify_files(daily.deployment_host(deployed), service.auth, entries)
        service.reference(service.previews())
        service.stable(daily.STABLE_ASSET)
    except daily.MUTATION_ERRORS:
        try:
            daily.withdraw_failed(service, deployed, withdrawal, fallback, CANDIDATE, run, daily.STABLE_ASSET,
                                  branch=BRANCH, alias=ALIAS, release_name=RELEASE_NAME)
        except daily.CandidateRemoved:
            raise
        except daily.MUTATION_ERRORS:
            raise GateError("Status penarikan belum pasti. Periksa Product QC sebelum percobaan lain.") from None
        raise GateError("Verifikasi gagal. Deployment kandidat QC telah dihapus.") from None
    print(f"Product QC privat terverifikasi. Deployment {deployed['id']}. https://{ALIAS}/")


def main(action, candidate, withdrawal):
    entries = files(candidate)
    if action == "prepare":
        daily.prepare(candidate, withdrawal)
        return
    require(action in {"preflight", "publish"}, "Mode Product QC tidak sah.")
    workflow_sha = common.dispatch_commit()
    token = os.environ.get("GITHUB_TOKEN")
    require(token, "Token GitHub Actions diperlukan.")
    if action == "preflight":
        live_preflight(token, workflow_sha, entries)
    else:
        publish(token, workflow_sha, candidate, withdrawal, entries)


if __name__ == "__main__":
    try:
        action, candidate_arg, withdrawal_arg = sys.argv[1:]
        main(action, Path(candidate_arg), Path(withdrawal_arg))
    except daily.MUTATION_ERRORS as error:
        print(str(error) if isinstance(error, GateError) else "Input gate atau hasil verifikasi tidak sah.", file=sys.stderr)
        sys.exit(1)
