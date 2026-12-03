"""Prepare and publish the daily static artifact on its own protected Pages branch."""

from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import urlencode, urlsplit

import daily_wrangler as wrangler
import release as common
from release import GateError, require

BRANCH = "layout4-daily-private"
ALIAS = f"{BRANCH}.{common.HOST}"
WORKFLOW = "gt2-layout4-daily.yml"
JOB = "Publish Daily Preview"
LICENSE = "licenses/THIRD-PARTY.txt"
LEGACY_LICENSE = "licenses/NOBLE-HASHES.txt"
STABLE = "b7b506c3-744e-4cd3-88bb-223d82c9e6be"
EXISTING_PREVIEW = "8955246f-c5a2-417d-a9eb-ab3ed65e1800"
EXISTING_HOST = f"{EXISTING_PREVIEW[:8]}.{common.HOST}"
REFERENCE_MANIFEST = "0cae24f27c1f71efea79166be3c4630972b9723af214ca264f5bd3db25d4e1fb"
OWNER_ID = 161348226
HEADER = "GT2 Hosted Daily release evidence"
QUOTA_HEADER = "GT2 Hosted Daily Direct Upload capacity"
WINDOW = timedelta(minutes=12)
MUTATION_ERRORS = (GateError, OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired)


class CandidateRemoved(GateError):
    """Recovery removed the candidate, but could not fully verify the withdrawal."""


def now():
    return datetime.now(timezone.utc)


def timestamp(value):
    parsed = datetime.fromisoformat(value)
    require(parsed.tzinfo is not None, "Waktu gate harus berzona.")
    return parsed


def issue_comment(token, issue, comment_id):
    for page in range(1, 5):
        comments = common.github(token, f"/issues/{issue}/comments?per_page=100&page={page}")
        for comment in comments:
            if comment.get("id") == comment_id:
                return comment
        if len(comments) < 100:
            break
    raise GateError("Komentar release tidak ditemukan pada issue atau PR yang diharapkan.")


def owner_comment(token, comment_id):
    require(type(comment_id) is int and comment_id > 0, "ID komentar owner diperlukan.")
    evidence = issue_comment(token, 41, comment_id)
    owner = evidence.get("user") or {}
    require(owner.get("id") == OWNER_ID and owner.get("login") == common.BOOTSTRAP_OWNER,
            "Pengesahan Hosted Daily harus berasal dari owner pada Issue #41.")
    return evidence


def record(evidence, header):
    body = re.fullmatch(header + r"\s+```json\s+(.+?)\s+```\s*", evidence["body"], re.DOTALL)
    require(body, "Komentar owner belum memakai format Hosted Daily.")
    parsed = json.loads(body[1])
    require(isinstance(parsed, dict), "Bukti Hosted Daily harus berupa objek.")
    return parsed


def load_gate(token, commit):
    evidence_id = os.environ.get("GT2_RELEASE_EVIDENCE")
    require(common.matches(r"[1-9][0-9]*", evidence_id), "ID bukti Hosted Daily diperlukan.")
    evidence = owner_comment(token, int(evidence_id))
    gate = record(evidence, HEADER)
    require(gate.get("project") == common.PROJECT and gate.get("branch") == BRANCH and
            gate.get("commit") == commit and gate.get("accessTeam") == common.ACCESS_TEAM and
            gate.get("stableDeployment") == STABLE and gate.get("protectedPreviewDeployment") == EXISTING_PREVIEW and
            gate.get("protectedPreview") == EXISTING_HOST, "Target, SHA, atau deployment acuan berbeda dari gate.")
    require(gate.get("previousDailyDeployment") == "none" or common.matches(common.ID, gate.get("previousDailyDeployment")),
            "ID preview harian sebelumnya diperlukan.")
    require(all(gate.get(field) is True for field in ("freePlan", "githubUsageBlocked", "wildcardPreviewAccess")) and
            type(gate.get("freeRemaining")) is int and gate["freeRemaining"] >= 2,
            "Free, Usage blocked, Access wildcard dan kapasitas dua upload perlu bukti aktual.")
    for key, pattern in (("reviewedHead", common.SHA), ("reviewedBase", common.SHA), ("candidate", common.DIGEST),
                         ("withdrawal", common.DIGEST), ("stableAsset", common.ASSET)):
        require(common.matches(pattern, gate.get(key)), "SHA review, artefak, atau aset produksi belum lengkap.")
    for key in ("reviewPr", "reviewComment", "quotaEvidence"):
        require(type(gate.get(key)) is int and gate[key] > 0, "Referensi review dan bukti kuota diperlukan.")
    quota = owner_comment(token, gate["quotaEvidence"])
    capacity = record(quota, QUOTA_HEADER)
    observed = timestamp(gate["quotaObservedAt"])
    current = now()
    require(capacity.get("project") == common.PROJECT and capacity.get("limit") == "Direct Upload" and
            type(capacity.get("remaining")) is int and capacity["remaining"] == gate["freeRemaining"] and
            timestamp(capacity["observedAt"]) == observed and
            common.matches(r"https://(?:github\.com/user-attachments/assets|user-images\.githubusercontent\.com)/[^\s]+",
                           capacity.get("attachment")), "Pengesahan kapasitas Direct Upload berbeda dari gate.")
    require(observed <= timestamp(quota["created_at"]) <= timestamp(quota["updated_at"]) <= current and
            current - observed <= timedelta(hours=24), "Bukti kapasitas Direct Upload harus aktual.")
    expiry = timestamp(gate["expiresAt"])
    require(current + WINDOW <= expiry <= current + timedelta(hours=24) and timestamp(evidence["updated_at"]) >= observed and
            min(timestamp(gate["pagesTokenValidUntil"]), timestamp(gate["accessTokenValidUntil"])) >= expiry,
            "Bukti atau kredensial tidak mencakup jendela upload dan penarikan.")
    return gate


def check_review(token, commit, gate):
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == commit, "Main berubah sejak dispatch.")
    pr = common.github(token, f"/pulls/{gate['reviewPr']}")
    merge = common.github(token, f"/git/commits/{commit}")
    require(pr["merged"] is True and pr["merge_commit_sha"] == commit and pr["base"]["ref"] == "main" and
            pr["head"]["sha"] == gate["reviewedHead"] and
            [parent["sha"] for parent in merge["parents"]] == [gate["reviewedBase"], gate["reviewedHead"]] and
            merge["message"].startswith("[CF-Pages-Skip]"), "Induk merge tidak sesuai review.")
    review = issue_comment(token, gate["reviewPr"], gate["reviewComment"])
    require(review.get("author_association") in ("OWNER", "MEMBER", "COLLABORATOR") and
            all(value in review["body"] for value in ("GT2 independent review: pass", gate["reviewedHead"], gate["reviewedBase"])),
            "Review independen exact head/base perlu dicatat pada PR.")


def once(token, commit, run):
    query = urlencode({"event": "workflow_dispatch", "head_sha": commit, "per_page": 100})
    response = common.github(token, f"/actions/workflows/{WORKFLOW}/runs?{query}")
    runs = response["workflow_runs"]
    require(response["total_count"] == len(runs) < 100 and any(str(item["id"]) == run for item in runs),
            "Riwayat percobaan Hosted Daily belum dapat dipastikan.")
    for item in runs:
        if str(item["id"]) == run:
            continue
        response = common.github(token, f"/actions/runs/{item['id']}/jobs?per_page=100")
        jobs = response["jobs"]
        require(response["total_count"] == len(jobs) < 100 and
                not any(job["name"] == JOB and job.get("conclusion") != "skipped" for job in jobs),
                "Commit review ini sudah memiliki percobaan publish. Periksa hasil sebelum release lain.")


def candidate_manifest(path):
    entries = common.manifest(path, license_name=LICENSE)
    js = next(name for name in entries if name.endswith(".js"))
    require(not re.search(rb"indexedDB|localStorage|sessionStorage|_layout4_synthetic|localhost|127\.0\.0\.1|\bfetch\(|"
                          rb"googleapis\.com|accounts\.google\.com|sourceMappingURL", (path / js).read_bytes()),
            "Bundle Hosted Daily memuat kode storage, jaringan, atau source map.")
    return entries


def prepare(candidate, withdrawal):
    candidate_manifest(candidate)
    common.prepare(candidate, withdrawal, license_name=LICENSE)


def get(host, path, headers=None):
    require(host in (ALIAS, common.ALIAS, common.HOST) or common.preview_host(host), "Host di luar target GT2.")
    require(path in ("/", "/index.html", "/_headers", "/rute-verifikasi-gt2-tidak-ada", f"/{LICENSE}", f"/{LEGACY_LICENSE}") or
            common.matches("/" + common.ASSET, path), "Rute verifikasi di luar daftar izin.")
    return common.request(f"https://{host}{path}", headers)


def private(host, path):
    status, headers, _ = get(host, path)
    location = urlsplit(headers.get("Location", ""))
    require(status in (302, 303) and location.scheme == "https" and location.netloc == common.ACCESS_TEAM and
            location.path.startswith("/cdn-cgi/access/login/"), f"Access belum terverifikasi pada {host}{path}.")


def verified_asset(host, path, auth, expected_status=200, expected=None, *, verify_headers=False):
    private(host, path)
    status, headers, data = get(host, path, auth)
    require(status == expected_status, f"Service Auth belum terverifikasi pada {host}{path} (HTTP {status}).")
    if expected is not None:
        require(common.hash_bytes(data) == expected, f"Hash berbeda pada {host}{path}.")
    if expected is not None or verify_headers:
        require(all(headers.get(key) == value for key, value in common.CSP.items()), f"Header berbeda pada {host}{path}.")
    return data


def verify_files(host, auth, entries):
    for name, expected in entries.items():
        if name == "_headers":
            continue
        route = {"index.html": "/", "404.html": "/rute-verifikasi-gt2-tidak-ada"}.get(name, "/" + name)
        verified_asset(host, route, auth, 404 if name == "404.html" else 200, expected)
    private_internal_routes(host, auth, entries["404.html"])


def private_internal_routes(host, auth, fallback_hash):
    private(host, "/index.html")
    private(host, "/_headers")
    status, _, data = get(host, "/_headers", auth)
    require(status == 404 and common.hash_bytes(data) == fallback_hash, "File _headers dapat diakses langsung.")


def old_preview(auth):
    for host in (common.ALIAS, EXISTING_HOST):
        data = verified_asset(host, "/", auth, verify_headers=True)
        references = set(re.findall(rb'''(?:src|href)=["']/(''' + common.ASSET.encode() + rb''')["']''', data))
        paths = {name.decode("ascii") for name in references}
        require(sorted(Path(name).suffix for name in paths) == [".css", ".js"], "Aset referensi preview tidak ditemukan.")
        entries = {name: common.hash_bytes(verified_asset(host, "/" + name, auth, verify_headers=True)) for name in paths | {LEGACY_LICENSE}}
        entries.update({"index.html": common.hash_bytes(data), "404.html": common.hash_bytes(
            verified_asset(host, "/rute-verifikasi-gt2-tidak-ada", auth, 404, verify_headers=True)),
            "_headers": common.hash_bytes((common.ROOT / "../../layout4-review/public/_headers").read_bytes())})
        require(common.manifest_digest(entries) == REFERENCE_MANIFEST, "Preview yang ada berbeda dari manifest awal.")
        private_internal_routes(host, auth, entries["404.html"])


def deployment_info(item):
    return (item.get("deployment_trigger") or {}).get("metadata") or {}


def owns(item, host):
    return any(value in (host, f"https://{host}") for value in item.get("aliases") or [])


def deployment_host(item):
    location = urlsplit(item.get("url") or "")
    require(common.matches(common.ID, item.get("id")) and location.scheme == "https" and
            common.preview_host(location.netloc) and location.path in ("", "/") and
            not location.query and not location.fragment, "Identitas deployment preview tidak sah.")
    return location.netloc


class Target:
    def __init__(self, account, token, auth):
        self.account = account
        self.token = token
        self.auth = auth

    def pages(self, path="", method="GET", allow_missing=False):
        return common.cloudflare(self.account, self.token, path, method, allow_missing)

    def production(self):
        project = self.pages()
        require(common.stable_deployment(project) == STABLE and project["production_branch"] != BRANCH,
                "Acuan produksi berubah atau cabang daily memakai produksi.")
        deployment = self.pages(f"/deployments/{STABLE}")
        require(deployment.get("id") == STABLE and deployment.get("environment") == "production" and
                (deployment.get("latest_stage") or {}).get("status") == "success", "Rollback produksi belum terverifikasi.")
    def stable(self, asset):
        self.production()
        verified_asset(common.HOST, "/", self.auth)
        verified_asset(common.HOST, "/" + asset, self.auth)

    def previews(self):
        previews = []
        for page in range(1, 5):
            batch = self.pages("/deployments?" + urlencode({"env": "preview", "per_page": 25, "page": page}))
            previews.extend(batch)
            if len(batch) < 25:
                require(len({item.get("id") for item in previews}) == len(previews), "Daftar preview berubah selama verifikasi.")
                return previews
        raise GateError("Daftar preview melebihi batas.")

    def reference(self, previews):
        prior = [item for item in previews if owns(item, common.ALIAS)]
        require(len(prior) == 1 and prior[0]["id"] == EXISTING_PREVIEW and deployment_host(prior[0]) == EXISTING_HOST and
                prior[0].get("environment") == "preview" and (prior[0].get("latest_stage") or {}).get("status") == "success",
                "Alias preview yang ada berubah dari acuan.")

    def preflight(self, asset, entries, gate=None):
        self.stable(asset)
        previews = self.previews()
        self.reference(previews)
        old_preview(self.auth)
        for path in ("/", "/index.html", "/_headers", "/rute-verifikasi-gt2-tidak-ada",
                     *("/" + name for name in entries if name.startswith(("assets/", "licenses/")))):
            private(ALIAS, path)
        daily = [item for item in previews if owns(item, ALIAS)]
        require(len(daily) <= 1, "Alias Hosted Daily tidak unik.")
        if gate:
            expected = gate["previousDailyDeployment"]
            require([item["id"] for item in daily] == ([] if expected == "none" else [expected]),
                    "Alias Hosted Daily sudah berubah.")
            if daily:
                require(daily[0].get("environment") == "preview" and deployment_info(daily[0]).get("branch") == BRANCH and
                        (daily[0].get("latest_stage") or {}).get("status") == "success", "Acuan Daily sebelumnya tidak sah.")
                verified_asset(deployment_host(daily[0]), "/", self.auth)
                verified_asset(ALIAS, "/", self.auth)
        return previews

    def credentials(self, expiry=None):
        status, _, body = common.request("https://api.cloudflare.com/client/v4/user/tokens/verify",
                                         {"Authorization": f"Bearer {self.token}"})
        verified = json.loads(body)
        result = verified.get("result") or {}
        require(status == 200 and verified.get("success") is True and result.get("status") == "active",
                "Token Pages belum aktif atau tidak dapat diverifikasi.")
        if result.get("expires_on"):
            require(timestamp(result["expires_on"]) >= (expiry or now() + WINDOW), "Token Pages segera kedaluwarsa.")

    def observe(self, baseline, commit, message):
        for attempt in range(7):
            previews = self.previews()
            self.reference(previews)
            candidates = [item for item in previews if item["id"] not in baseline and item.get("environment") == "preview" and
                          all(deployment_info(item).get(key) == value for key, value in
                              (("branch", BRANCH), ("commit_hash", commit), ("commit_message", message)))]
            require(len(candidates) <= 1, "Percobaan Hosted Daily tidak dapat diidentifikasi secara unik.")
            if candidates:
                item = candidates[0]
                deployment_host(item)
                stage = item.get("latest_stage") or {}
                if stage.get("name") == "deploy" and stage.get("status") == "success" and owns(item, ALIAS):
                    return item
                if stage.get("status") in ("failure", "canceled") or (
                        attempt == 6 and stage.get("name") == "deploy" and stage.get("status") == "success"):
                    return item
            if attempt < 6:
                time.sleep(4)
        raise GateError("Hasil upload belum pasti. Periksa deployment sebelum mencoba lagi.")

    def upload(self, directory, baseline, commit, message):
        wrangler.verify_cli(wrangler.CLI)
        arguments = [str(common.ROOT / "node_modules/.bin/wrangler"), "pages", "deploy", str(directory),
                     "--project-name", common.PROJECT, "--branch", BRANCH, "--commit-hash", commit,
                     "--commit-message", message, "--force"]
        try:
            subprocess.run(arguments, cwd="/tmp", env={"PATH": os.environ["PATH"], "CI": "true",
                           "CLOUDFLARE_ACCOUNT_ID": self.account, "CLOUDFLARE_API_TOKEN": self.token,
                           "WRANGLER_SEND_METRICS": "false", "WRANGLER_WRITE_LOGS": "false"}, stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False, timeout=100)
        except (OSError, subprocess.TimeoutExpired):
            pass  # Observe provider state without a blind re-upload.
        return self.observe(baseline, commit, message)


def target():
    return Target(*common.pages_credentials(), common.access_credentials())


def preflight(candidate, _unused):
    common.dispatch_commit()
    service = target()
    service.credentials()
    # Historic production asset is used only for the read-only probe. Publish binds a fresh owner gate.
    previews = service.preflight("assets/index-BobMpAca.js", candidate_manifest(candidate))
    print(f"Token Pages, Service Auth, preview sebelumnya dan produksi lulus. Alias harian: "
          f"{'aktif' if any(owns(item, ALIAS) for item in previews) else 'belum ada'}.")
    print("Preflight tidak mengukur sisa kuota akun atau izin upload.")


def remove_candidate(service, candidate_id, commit, message):
    require(common.matches(common.ID, candidate_id), "ID kandidat penarikan tidak sah.")
    path = f"/deployments/{candidate_id}"
    failed = service.pages(path, allow_missing=True)
    if failed is None:
        return
    metadata = deployment_info(failed)
    require(failed.get("id") == candidate_id and failed.get("environment") == "preview" and not owns(failed, ALIAS) and
            metadata.get("branch") == BRANCH and metadata.get("commit_hash") == commit and metadata.get("commit_message") == message,
            "Deployment kandidat masih memegang alias atau tidak cocok dengan percobaan.")
    service.pages(path + "?force=false", "DELETE")
    require(service.pages(path, allow_missing=True) is None, "Preview gagal masih ada.")


def withdraw_failed(service, candidate_live, withdrawal, fallback, commit, run, asset):
    candidate_id = candidate_live["id"]
    message = f"GT2 Hosted Daily {run}"
    current = service.previews()
    service.reference(current)
    service.production()
    holders = [item["id"] for item in current if owns(item, ALIAS)]
    require(len(holders) <= 1, "Alias Daily tidak unik sebelum penarikan.")
    withdrawal_error = None
    withdrawn = None
    if holders == [candidate_id]:
        try:
            withdrawn = service.upload(withdrawal, {item["id"] for item in current}, commit, f"GT2 Hosted Daily withdrawal {run}")
        except MUTATION_ERRORS as error:
            withdrawal_error = error
    # Remove the exact failed immutable deployment independently of HTTP Access on the withdrawal.
    remove_candidate(service, candidate_id, commit, message)
    if withdrawal_error:
        raise CandidateRemoved("Kandidat gagal telah dihapus. Status upload penarikan belum dapat dipastikan.") from None
    if withdrawn is not None:
        try:
            require(owns(withdrawn, ALIAS) and (withdrawn.get("latest_stage") or {}).get("status") == "success",
                    "Penarikan Daily tidak memegang alias dengan status sukses.")
            verify_files(ALIAS, service.auth, fallback)
            verify_files(deployment_host(withdrawn), service.auth, fallback)
        except MUTATION_ERRORS:
            raise CandidateRemoved("Kandidat gagal telah dihapus. Proteksi halaman penarikan perlu diperiksa.") from None
    service.reference(service.previews())
    service.stable(asset)


def publish(candidate, withdrawal):
    commit = common.dispatch_commit()
    token = os.environ.get("GITHUB_TOKEN")
    run = os.environ.get("GITHUB_RUN_ID")
    require(token and common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
            "Identitas dispatch baru diperlukan.")
    gate = load_gate(token, commit)
    approved, fallback = candidate_manifest(candidate), common.manifest(withdrawal, withdrawal=True)
    require(common.manifest_digest(approved) == gate["candidate"] and common.manifest_digest(fallback) == gate["withdrawal"],
            "Hash kandidat atau penarikan berbeda dari gate.")
    check_review(token, commit, gate)
    once(token, commit, run)
    service = target()
    service.credentials(timestamp(gate["expiresAt"]))
    previews = service.preflight(gate["stableAsset"], approved, gate)
    require(not any(deployment_info(item).get("commit_hash") == commit and deployment_info(item).get("branch") == BRANCH
                    for item in previews), "Commit ini sudah pernah digunakan untuk Hosted Daily.")
    baseline = {item["id"] for item in previews}
    require(now() + WINDOW <= timestamp(gate["expiresAt"]), "Waktu untuk upload dan penarikan tidak mencukupi.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == commit, "Main berubah saat preflight.")
    candidate_live = service.upload(candidate, baseline, commit, f"GT2 Hosted Daily {run}")
    try:
        require(owns(candidate_live, ALIAS) and (candidate_live.get("latest_stage") or {}).get("status") == "success",
                "Kandidat tidak mencapai status sukses pada alias Daily.")
        verify_files(ALIAS, service.auth, approved)
        verify_files(deployment_host(candidate_live), service.auth, approved)
        service.reference(service.previews())
        service.stable(gate["stableAsset"])
    except MUTATION_ERRORS:
        try:
            withdraw_failed(service, candidate_live, withdrawal, fallback, commit, run, gate["stableAsset"])
        except CandidateRemoved:
            raise
        except MUTATION_ERRORS:
            raise GateError("Status penarikan belum dapat dipastikan. Periksa Hosted Daily sebelum percobaan lain.") from None
        raise GateError("Verifikasi gagal. Deployment kandidat telah dihapus.") from None
    print(f"Hosted Daily privat terverifikasi. Deployment {candidate_live['id']}. https://{ALIAS}/")


if __name__ == "__main__":
    try:
        action, candidate_arg, withdrawal_arg = sys.argv[1:]
        modes = {"prepare": prepare, "preflight": preflight, "publish": publish}
        require(action in modes, "Mode Hosted Daily tidak sah.")
        modes[action](Path(candidate_arg), Path(withdrawal_arg))
    except MUTATION_ERRORS as error:
        print(str(error) if isinstance(error, GateError) else "Input gate atau hasil verifikasi tidak sah.", file=sys.stderr)
        sys.exit(1)
