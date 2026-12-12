"""Prepare and publish the daily static artifact on its own protected Pages branch."""

from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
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
PRODUCT_QC_ALIAS = f"product-qc-private.{common.HOST}"
JOB = "Publish Daily Preview"
LICENSE = "licenses/THIRD-PARTY.txt"
LEGACY_LICENSE = "licenses/NOBLE-HASHES.txt"
STABLE = "b7b506c3-744e-4cd3-88bb-223d82c9e6be"
EXISTING_PREVIEW = "8955246f-c5a2-417d-a9eb-ab3ed65e1800"
EXISTING_HOST = f"{EXISTING_PREVIEW[:8]}.{common.HOST}"
REFERENCE_MANIFEST = "0cae24f27c1f71efea79166be3c4630972b9723af214ca264f5bd3db25d4e1fb"
OWNER_ID = 161348226
POLICY = 7364206184
FREE_PLAN = 7350295254
GITHUB_BUDGET = 7348850665
ACCESS_NOT_CREATED = 7350295254
ACCESS_CREATED = 7350631958
STABLE_ASSET = "assets/index-BobMpAca.js"
HEADER = "GT2 Hosted Daily execution evidence"
ACCESS_WINDOW_HEADER = "GT2 Hosted Daily Access credential window"
COST_MAX_AGE = timedelta(days=7)
WINDOW = timedelta(minutes=12)
MUTATION_ERRORS = (GateError, OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired)


class CandidateRemoved(GateError):
    """Recovery removed the candidate, but could not fully verify the withdrawal."""


def now():
    return datetime.now(timezone.utc)


def timestamp(value):
    parsed = datetime.fromisoformat(value)
    require(parsed.tzinfo is not None and parsed.utcoffset() is not None, "Waktu gate harus berzona.")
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


def is_owner(comment):
    user = comment.get("user") or {}
    return user.get("id") == OWNER_ID and user.get("login") == common.BOOTSTRAP_OWNER


def owner_comment(token, comment_id):
    require(type(comment_id) is int and comment_id > 0, "ID komentar owner diperlukan.")
    evidence = issue_comment(token, 41, comment_id)
    require(is_owner(evidence), "Pengesahan Hosted Daily harus berasal dari owner pada Issue #41.")
    return evidence


def record(evidence, header):
    body = re.fullmatch(header + r"\s+```json\s+(.+?)\s+```\s*", evidence["body"], re.DOTALL)
    require(body, "Catatan belum memakai format Hosted Daily.")
    parsed = json.loads(body[1])
    require(isinstance(parsed, dict), "Bukti Hosted Daily harus berupa objek.")
    return parsed


def owner_source(token, number, fragments, max_age=None):
    source = owner_comment(token, number)
    require(all(fragment in source["body"] for fragment in fragments), "Isi sumber standing policy berubah.")
    created = timestamp(source["created_at"])
    require(created <= now() and (max_age is None or now() - created <= max_age),
            "Bukti Free plan atau GitHub $0 Usage blocked sudah kedaluwarsa.")
    return source


def cost_sources(token, gate):
    owner_source(token, POLICY, ("Recurring release blocker", "one candidate deployment POST",
                                 "at most one reserved withdrawal POST", "Record capacity as unknown"))
    owner_source(token, gate["freePlanEvidence"], ("Workers Free Active", "Zero Trust Free", common.ACCESS_TEAM.split(".")[0]),
                 COST_MAX_AGE)
    owner_source(token, gate["githubBudgetEvidence"], ("GitHub Free $0/month", "Usage blocked"), COST_MAX_AGE)


def load_gate(token):
    pr_number = os.environ.get("GT2_REVIEWED_PR")
    review_id = os.environ.get("GT2_RELEASE_EVIDENCE")
    require(all(common.matches(r"[1-9][0-9]*", value) for value in (pr_number, review_id)),
            "PR dan ID catatan review Hosted Daily diperlukan.")
    review = issue_comment(token, int(pr_number), int(review_id))
    # GitHub Actions can downgrade author_association when the caller is the repository integration.
    require(is_owner(review) or review.get("author_association") in ("OWNER", "MEMBER", "COLLABORATOR"),
            "Sumber catatan review Hosted Daily tidak tepercaya.")
    approved = re.fullmatch(r"GT2 independent review: pass\s+(" + HEADER + r"\s+```json\s+.+?\s+```)\s*",
                            review["body"], re.DOTALL)
    require(approved, "Catatan review independen Hosted Daily diperlukan.")
    gate = record({"body": approved[1]}, HEADER)
    required = {"reviewedHead", "reviewedBase", "candidate", "withdrawal",
                "previousDailyDeployment", "freePlanEvidence", "githubBudgetEvidence"}
    require(set(gate) - {"accessWindowEvidence"} == required, "Field catatan review Hosted Daily tidak cocok.")
    require(gate["previousDailyDeployment"] == "none" or common.matches(common.ID, gate["previousDailyDeployment"]),
            "ID preview harian sebelumnya diperlukan.")
    for key, pattern in (("reviewedHead", common.SHA), ("reviewedBase", common.SHA), ("candidate", common.DIGEST),
                         ("withdrawal", common.DIGEST)):
        require(common.matches(pattern, gate[key]), "SHA review atau hash artefak belum lengkap.")
    created = timestamp(review["created_at"])
    cutoff = created + timedelta(hours=24)
    require(created <= now() and now() + WINDOW <= cutoff, "Catatan review kedaluwarsa atau jendela release tidak cukup.")
    cost_sources(token, gate)
    return gate | {"reviewPr": int(pr_number), "reviewComment": int(review_id), "expiresAt": cutoff}


def check_review(token, commit, gate):
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == commit, "Main berubah sejak dispatch.")
    pr = common.github(token, f"/pulls/{gate['reviewPr']}")
    merge = common.github(token, f"/git/commits/{commit}")
    require(pr["merged"] is True and pr["merge_commit_sha"] == commit and pr["base"]["ref"] == "main" and
            pr["head"]["sha"] == gate["reviewedHead"] and
            pr["head"]["repo"]["full_name"] == common.REPO and
            [parent["sha"] for parent in merge["parents"]] == [gate["reviewedBase"], gate["reviewedHead"]] and
            merge["message"].startswith("[CF-Pages-Skip]"), "Induk merge tidak sesuai review.")


def access_window_from_owner(token, evidence_id, client_id):
    evidence = owner_comment(token, evidence_id)
    window = record(evidence, ACCESS_WINDOW_HEADER)
    require(window.get("team") == common.ACCESS_TEAM and
            window.get("clientIdSha256") == common.hash_bytes(client_id.encode("utf-8")) and window.get("enabled") is True and
            window.get("currentSecretStored") is True and window.get("previousSecretOverlap") is False,
            "Bukti waktu Access berbeda dari kredensial aktif.")
    recorded = timestamp(evidence["created_at"])
    require(recorded <= now(), "Waktu bukti Access belum berlaku.")
    if "expiresAt" in window:
        require("durationEvidence" not in window, "Gunakan satu jenis bukti jendela Access.")
        return timestamp(window["expiresAt"])

    # The original token was not in place at the first checkpoint. Its 24 h
    # duration therefore guarantees at least this much validity, independently of the exact creation minute.
    require(window.get("durationEvidence") == {"hours": 24, "after": ACCESS_NOT_CREATED, "installed": ACCESS_CREATED} and
            window.get("durationUnchanged") is True, "Bukti durasi token Access belum terikat checkpoint.")
    before = owner_source(token, ACCESS_NOT_CREATED, ("No new service credentials", "yet been approved/configured"))
    installed = owner_source(token, ACCESS_CREATED, ("GT2 GitHub Actions", "GT2_EXISTING_ACCESS_CLIENT_ID",
                                                     "GT2_EXISTING_ACCESS_CLIENT_SECRET"))
    earliest, latest = (timestamp(note["created_at"]) for note in (before, installed))
    require(all(note["created_at"] == note["updated_at"] for note in (before, installed)) and
            earliest < latest <= recorded, "Urutan checkpoint token Access tidak terverifikasi.")
    return earliest + timedelta(hours=24)



def once(token, commit, run, *, workflow=WORKFLOW, job=JOB, all_commits=False, first_attempt=False,
         prewrite_rejections=None):
    filters = {"event": "workflow_dispatch", "per_page": 100}
    if not all_commits:
        filters["head_sha"] = commit
    response = common.github(token, f"/actions/workflows/{workflow}/runs?{urlencode(filters)}")
    runs = response["workflow_runs"]
    require(response["total_count"] == len(runs) < 100 and any(str(item["id"]) == run for item in runs),
            "Riwayat percobaan Hosted Daily belum dapat dipastikan.")
    for item in runs:
        if str(item["id"]) == run:
            continue
        attempt = "/attempts/1" if all_commits or first_attempt else ""
        response = common.github(token, f"/actions/runs/{item['id']}{attempt}/jobs?per_page=100")
        jobs = response["jobs"]
        require(response["total_count"] == len(jobs) < 100, "Riwayat job publish belum dapat dipastikan.")
        attempted = [item_job for item_job in jobs if item_job["name"] == job and item_job.get("conclusion") != "skipped"]
        if (prewrite_rejections and len(attempted) == 1 and item.get("run_attempt") == 1 and
                attempted[0].get("conclusion") == "failure" and
                prewrite_rejections.get(item["id"]) == (item.get("head_sha"), attempted[0].get("id"))):
            continue
        require(not attempted, "Commit review ini sudah memiliki percobaan publish. Periksa hasil sebelum release lain.")


def candidate_manifest(path):
    entries = common.manifest(path, license_name=LICENSE)
    require({item.relative_to(path).as_posix() for item in path.rglob("*") if item.is_dir()} == {"assets", "licenses"},
            "Artefak memuat direktori di luar daftar izin.")
    js = next(name for name in entries if name.endswith(".js"))
    require(not re.search(rb"indexedDB|localStorage|sessionStorage|_layout4_synthetic|localhost|127\.0\.0\.1|\bfetch\(|"
                          rb"googleapis\.com|accounts\.google\.com|sourceMappingURL", (path / js).read_bytes()),
            "Bundle Hosted Daily memuat kode storage, jaringan, atau source map.")
    return entries


def reviewed_artifacts(candidate, withdrawal, gate):
    approved, fallback = candidate_manifest(candidate), common.manifest(withdrawal, withdrawal=True)
    require(not any(item.is_dir() for item in withdrawal.iterdir()), "Artefak penarikan harus hanya berisi file statis.")
    require(common.manifest_digest(approved) == gate["candidate"] and common.manifest_digest(fallback) == gate["withdrawal"],
            "Hash kandidat atau penarikan berbeda dari gate.")
    return approved, fallback


def prepare(candidate, withdrawal):
    candidate_manifest(candidate)
    common.prepare(candidate, withdrawal, license_name=LICENSE)


def get(host, path, headers=None):
    require(host in (ALIAS, common.ALIAS, common.HOST, PRODUCT_QC_ALIAS) or common.preview_host(host), "Host di luar target GT2.")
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
    project = common.PROJECT
    branch = BRANCH
    alias = ALIAS

    def __init__(self, account, token, auth):
        self.account = account
        self.token = token
        self.auth = auth

    def pages(self, path="", method="GET", allow_missing=False):
        return common.cloudflare(self.account, self.token, path, method, allow_missing)

    def production(self):
        project = self.pages()
        require(common.stable_deployment(project) == STABLE and project["production_branch"] != self.branch,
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

    def pages_expiry(self):
        status, _, body = common.request("https://api.cloudflare.com/client/v4/user/tokens/verify",
                                         {"Authorization": f"Bearer {self.token}"})
        verified = json.loads(body)
        result = verified.get("result") or {}
        require(status == 200 and verified.get("success") is True and result.get("status") == "active",
                "Token Pages belum aktif atau tidak dapat diverifikasi.")
        require(result.get("expires_on"), "Waktu kedaluwarsa token Pages belum dapat diverifikasi.")
        return timestamp(result["expires_on"])

    def access_expiry(self, git_token=None, evidence_id=None):
        client_id = self.auth["CF-Access-Client-Id"]
        if evidence_id:
            return access_window_from_owner(git_token, evidence_id, client_id)
        name = "GT2 GitHub Actions"
        matches = self.access_token_matches(client_id, name=name)
        if not matches:
            matches = self.access_token_matches(client_id)
        require(matches, "Client ID dari Actions tidak ditemukan dalam inventaris metadata Access akun Pages.")
        require(len(matches) == 1 and matches[0].get("name") == name, "Identitas token Access dari Actions tidak unik atau nama token berbeda.")
        metadata = matches[0]
        require(metadata.get("enabled") is not False, "Metadata Cloudflare menunjukkan token Access dari Actions dinonaktifkan.")
        require(metadata.get("expires_at"), "Metadata token Access yang cocok tidak menyertakan waktu kedaluwarsa.")
        # An identifier survives secret rotation. During overlap, a valid probe may still use the older secret.
        overlap = metadata.get("previous_client_secret_expires_at")
        require(overlap, "Metadata provider tidak membuktikan jendela secret Access yang dipakai. Bukti owner diperlukan.")
        token_expiry, old_expiry = timestamp(metadata["expires_at"]), timestamp(overlap)
        return min(token_expiry, old_expiry) if old_expiry > now() else token_expiry

    def access_token_matches(self, client_id, *, name=None):
        matches = []
        filters = {"name": name} if name else {}
        for page in range(1, 5):
            query = urlencode({**filters, "per_page": 10, "page": page})
            status, _, body = common.request(
                f"https://api.cloudflare.com/client/v4/accounts/{self.account}/access/service_tokens?{query}",
                {"Authorization": f"Bearer {self.token}"},
            )
            require(status not in (401, 403),
                    "Scope token Pages saat ini tidak dapat membaca waktu kedaluwarsa Access. Bukti kredensial Access diperlukan.")
            require(status == 200, f"Cloudflare menolak pembacaan metadata Access (HTTP {status}).")
            document = json.loads(body)
            items = document.get("result")
            require(document.get("success") is True and isinstance(items, list) and
                    all(isinstance(item, dict) for item in items), "Metadata token Access tidak sah.")
            matches.extend(item for item in items if item.get("client_id") == client_id)
            if len(items) < 10:
                return matches
        raise GateError("Daftar metadata token Access melebihi batas pemeriksaan.")

    def observe(self, baseline, commit, message):
        for attempt in range(7):
            previews = self.previews()
            self.reference(previews)
            candidates = [item for item in previews if item["id"] not in baseline and item.get("environment") == "preview" and
                          all(deployment_info(item).get(key) == value for key, value in
                              (("branch", self.branch), ("commit_hash", commit), ("commit_message", message)))]
            require(len(candidates) <= 1, "Percobaan Hosted Daily tidak dapat diidentifikasi secara unik.")
            if candidates:
                item = candidates[0]
                deployment_host(item)
                stage = item.get("latest_stage") or {}
                if stage.get("name") == "deploy" and stage.get("status") == "success" and owns(item, self.alias):
                    return item
                if stage.get("status") in ("failure", "canceled") or (
                        attempt == 6 and stage.get("name") == "deploy" and stage.get("status") == "success"):
                    return item
            if attempt < 6:
                time.sleep(4)
        raise GateError("Hasil upload belum pasti. Periksa deployment sebelum mencoba lagi.")

    def upload(self, directory, baseline, commit, message, *, no_bundle=False):
        wrangler.verify_cli(wrangler.CLI)
        arguments = [str(common.ROOT / "node_modules/.bin/wrangler"), "pages", "deploy", str(directory),
                     "--project-name", self.project, "--branch", self.branch, "--commit-hash", commit,
                     "--commit-message", message, "--force"]
        if no_bundle:
            arguments.append("--no-bundle")
        try:
            with TemporaryDirectory() as isolated:
                subprocess.run(arguments, cwd=isolated, env={"PATH": os.environ["PATH"], "CI": "true",
                               "CLOUDFLARE_ACCOUNT_ID": self.account, "CLOUDFLARE_API_TOKEN": self.token,
                               "WRANGLER_SEND_METRICS": "false", "WRANGLER_WRITE_LOGS": "false"}, stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False, timeout=100)
        except (OSError, subprocess.TimeoutExpired):
            pass  # Observe provider state without a blind re-upload.
        return self.observe(baseline, commit, message)


def target():
    return Target(*common.pages_credentials(), common.access_credentials())


def preflight(candidate, withdrawal):
    commit = common.dispatch_commit()
    git_token = os.environ.get("GITHUB_TOKEN")
    gate = load_gate(git_token) if os.environ.get("GT2_RELEASE_EVIDENCE") else None
    if gate:
        check_review(git_token, commit, gate)
        approved, _ = reviewed_artifacts(candidate, withdrawal, gate)
    else:
        approved = candidate_manifest(candidate)
    service = target()
    pages_expiry = service.pages_expiry()
    require(pages_expiry >= now() + WINDOW, "Token Pages segera kedaluwarsa.")
    window_error = None
    try:
        access_expiry = service.access_expiry(git_token, gate.get("accessWindowEvidence") if gate else None)
    except GateError as error:
        window_error = error
    previews = service.preflight(STABLE_ASSET, approved, gate)
    print(f"Token Pages, Service Auth, preview sebelumnya dan produksi lulus. Alias harian: "
          f"{'aktif' if any(owns(item, ALIAS) for item in previews) else 'belum ada'}.", flush=True)
    if window_error:
        if not gate or not gate.get("accessWindowEvidence"):
            fingerprint = common.hash_bytes(service.auth["CF-Access-Client-Id"].encode("utf-8"))
            print(f"Fingerprint SHA-256 Client ID untuk mengikat bukti owner: {fingerprint}", flush=True)
        raise window_error
    deadline = min(pages_expiry, access_expiry, gate["expiresAt"]) if gate else min(pages_expiry, access_expiry)
    require(deadline >= now() + WINDOW, "Jendela kredensial atau review tidak cukup untuk release.")
    print(f"Jendela kredensial lulus. Pemeriksaan {'terikat review' if gate else 'diagnostik tanpa bukti release'}. "
          "Kapasitas Direct Upload akun tidak diketahui.")


def remove_candidate(service, candidate_id, commit, message, *, branch=BRANCH, alias=ALIAS):
    require(common.matches(common.ID, candidate_id), "ID kandidat penarikan tidak sah.")
    path = f"/deployments/{candidate_id}"
    failed = service.pages(path, allow_missing=True)
    if failed is None:
        return
    metadata = deployment_info(failed)
    require(failed.get("id") == candidate_id and failed.get("environment") == "preview" and not owns(failed, alias) and
            metadata.get("branch") == branch and metadata.get("commit_hash") == commit and metadata.get("commit_message") == message,
            "Deployment kandidat masih memegang alias atau tidak cocok dengan percobaan.")
    service.pages(path + "?force=false", "DELETE")
    require(service.pages(path, allow_missing=True) is None, "Preview gagal masih ada.")


def withdraw_failed(service, candidate_live, withdrawal, fallback, commit, run, asset, *,
                    branch=BRANCH, alias=ALIAS, release_name="GT2 Hosted Daily"):
    candidate_id = candidate_live["id"]
    message = f"{release_name} {run}"
    current = service.previews()
    service.reference(current)
    service.production()
    holders = [item["id"] for item in current if owns(item, alias)]
    require(len(holders) <= 1, "Alias Daily tidak unik sebelum penarikan.")
    withdrawal_error = None
    withdrawn = None
    if holders == [candidate_id]:
        try:
            withdrawn = service.upload(withdrawal, {item["id"] for item in current}, commit, f"{release_name} withdrawal {run}")
        except MUTATION_ERRORS as error:
            withdrawal_error = error
    # Remove the exact failed immutable deployment independently of HTTP Access on the withdrawal.
    remove_candidate(service, candidate_id, commit, message, branch=branch, alias=alias)
    if withdrawal_error:
        raise CandidateRemoved("Kandidat gagal telah dihapus. Status upload penarikan belum dapat dipastikan.") from None
    if withdrawn is not None:
        try:
            require(owns(withdrawn, alias) and (withdrawn.get("latest_stage") or {}).get("status") == "success",
                    "Penarikan Daily tidak memegang alias dengan status sukses.")
            verify_files(alias, service.auth, fallback)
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
    gate = load_gate(token)
    approved, fallback = reviewed_artifacts(candidate, withdrawal, gate)
    check_review(token, commit, gate)
    once(token, commit, run)
    service = target()
    deadline = min(gate["expiresAt"], service.pages_expiry(), service.access_expiry(token, gate.get("accessWindowEvidence")))
    require(now() + WINDOW <= deadline, "Waktu kredensial tidak cukup untuk upload dan penarikan.")
    previews = service.preflight(STABLE_ASSET, approved, gate)
    require(not any(deployment_info(item).get("commit_hash") == commit and deployment_info(item).get("branch") == BRANCH
                    for item in previews), "Commit ini sudah pernah digunakan untuk Hosted Daily.")
    baseline = {item["id"] for item in previews}
    require(now() + WINDOW <= deadline, "Waktu untuk upload dan penarikan tidak mencukupi.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == commit, "Main berubah saat preflight.")
    print(f"Bukti publish: policy={POLICY}, freePlan={gate['freePlanEvidence']}, githubUsageBlocked={gate['githubBudgetEvidence']}, "
          f"pr={gate['reviewPr']}, review={gate['reviewComment']}, commit={commit}, kandidat={gate['candidate']}, "
          f"penarikan={gate['withdrawal']}, previousDailyDeployment={gate['previousDailyDeployment']}, capacity=unknown, "
          f"accessWindowSource={gate.get('accessWindowEvidence', 'provider')}, credentialDeadline={deadline.isoformat()}.",
          flush=True)
    candidate_live = service.upload(candidate, baseline, commit, f"GT2 Hosted Daily {run}")
    status = (candidate_live.get("latest_stage") or {}).get("status")
    require(status not in ("failure", "canceled") or owns(candidate_live, ALIAS),
            "Cloudflare menolak atau membatalkan kandidat sebelum alias berpindah.")
    try:
        require(owns(candidate_live, ALIAS) and (candidate_live.get("latest_stage") or {}).get("status") == "success",
                "Kandidat tidak mencapai status sukses pada alias Daily.")
        verify_files(ALIAS, service.auth, approved)
        verify_files(deployment_host(candidate_live), service.auth, approved)
        service.reference(service.previews())
        service.stable(STABLE_ASSET)
    except MUTATION_ERRORS:
        try:
            withdraw_failed(service, candidate_live, withdrawal, fallback, commit, run, STABLE_ASSET)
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
