"""Verify and publish only the isolated Layout 4 preview. No credential values are logged."""

import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROJECT = "gt2-native-alpha"
BRANCH = "layout4-private"
HOST = f"{PROJECT}.pages.dev"
ALIAS = f"{BRANCH}.{HOST}"
ACCESS_TEAM = "gt2-native-alpha-pages.cloudflareaccess.com"
USER_AGENT = "GT2 Layout 4 CI/1.0 (GitHub Actions; Cloudflare Pages verification)"
REPO = "rovainc-studio/gajian-terkendali-lab"
REVIEW = "GT2 Layout 4 private review"
WITHDRAW = "GT2 Layout 4 withdrawal"
BOOTSTRAP = "GT2 Layout 4 bootstrap"
BOOTSTRAP_JOB = "Bootstrap GT2 once"
BOOTSTRAP_PUBLISH_JOB = "Publish bootstrapped GT2 once"
BOOTSTRAP_OWNER = "Rovainc"
PREWRITE_REJECTIONS = {
    46921352357: ("1969f3b6fc5cb2adcffa61f2757ddb1e4a9be083", 143603991463),
    46921968421: ("fdbba10fc670ecbf9cd2d945dd18598e256e68cc", 143606160560),
}
BOOTSTRAP_COST_SOURCES = [
    f"https://github.com/{REPO}/issues/41#issuecomment-7348850665",
    f"https://github.com/{REPO}/issues/41#issuecomment-7350295254",
    "https://developers.cloudflare.com/pages/get-started/direct-upload/",
    "https://developers.cloudflare.com/pages/functions/pricing/",
]
ROOT = Path(__file__).resolve().parent
CSP = dict(line.strip().split(": ", 1) for line in (ROOT / "../../layout4-review/public/_headers").read_text().splitlines()[1:])
ASSET = r"assets/index-[A-Za-z0-9_-]+\.(?:css|js)"
SHA = r"[0-9a-f]{40}"
DIGEST = r"[0-9a-f]{64}"
ID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"


class GateError(Exception):
    pass


def require(condition, reason):
    if not condition:
        raise GateError(reason)


def matches(pattern, value):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request(url, headers=None, method="GET"):
    req = Request(url, headers={**(headers or {}), "User-Agent": USER_AGENT}, method=method)
    try:
        response = build_opener(NoRedirects()).open(req, timeout=20)
    except HTTPError as error:
        response = error
    with response:
        body = response.read(2_000_001)
        require(len(body) <= 2_000_000, "Respons verifikasi melampaui batas.")
        return response.status, response.headers, body


def hash_bytes(data):
    return hashlib.sha256(data).hexdigest()


def manifest(directory, withdrawal=False, *, license_name="licenses/NOBLE-HASHES.txt"):
    require(directory.is_dir() and not directory.is_symlink(), "Direktori artefak tidak sah.")
    paths = list(directory.rglob("*"))
    require(all(not path.is_symlink() for path in paths), "Artefak memuat symlink.")
    files = {path.relative_to(directory).as_posix(): path for path in paths if path.is_file()}
    fixed = {"_headers", "404.html", "index.html"}
    if not withdrawal:
        fixed.add(license_name)
    require(fixed <= files.keys() and all(name in fixed or matches(ASSET, name) for name in files),
            "Artefak memuat berkas di luar daftar izin.")
    assets = list(files.keys() - fixed)
    require(not assets if withdrawal else sorted(Path(name).suffix for name in assets) == [".css", ".js"],
            "Aset kandidat atau rollback tidak lengkap.")
    require(files["_headers"].read_bytes() == (ROOT / "../../layout4-review/public/_headers").read_bytes(),
            "Header artefak berbeda dari konfigurasi review.")
    require(all(path.stat().st_size <= 1_000_000 for path in files.values()), "Berkas artefak terlalu besar.")
    if not withdrawal:
        index = files["index.html"].read_text()
        require(all(f'"/{asset}"' in index for asset in assets), "Entry kandidat tidak merujuk aset yang direview.")
    return {name: hash_bytes(path.read_bytes()) for name, path in sorted(files.items())}


def manifest_digest(entries):
    return hash_bytes(json.dumps(entries, sort_keys=True, separators=(",", ":")).encode())


def canary_manifest(directory):
    paths = list(directory.iterdir())
    require({path.name for path in paths} == {"_headers", "404.html", "index.html", "canary.css"} and
            all(path.is_file() and not path.is_symlink() and path.stat().st_size <= 4096 for path in paths),
            "Berkas bootstrap di luar daftar izin statis.")
    require((directory / "_headers").read_bytes() == (ROOT / "../../layout4-review/public/_headers").read_bytes(),
            "Header bootstrap berbeda dari artefak review.")
    return {path.name: hash_bytes(path.read_bytes()) for path in paths}


def preview_host(host):
    return matches(r"[0-9a-f]{8}\." + re.escape(HOST), host)


def owns_alias(item):
    return any(alias in (ALIAS, "https://" + ALIAS) for alias in item.get("aliases") or [])


def access_request(host, path, headers=None):
    require(host in (HOST, ALIAS) or preview_host(host), "Host di luar cakupan Access GT2.")
    require(path.startswith("/"), "Rute verifikasi Access tidak sah.")
    return request(f"https://{host}{path}", headers)


def access_credentials():
    client_id, secret = os.environ.get("CF_ACCESS_CLIENT_ID"), os.environ.get("CF_ACCESS_CLIENT_SECRET")
    require(client_id and secret, "Kredensial Access yang sudah diotorisasi diperlukan.")
    return {"CF-Access-Client-Id": client_id, "CF-Access-Client-Secret": secret}


def access_team(host, path):
    status, headers, _ = access_request(host, path)
    location = urlsplit(headers.get("Location", ""))
    require(status in (302, 303) and location.scheme == "https" and matches(r"[a-z0-9-]+\.cloudflareaccess\.com", location.netloc) and
            location.path.startswith("/cdn-cgi/access/login/"), f"Access belum terverifikasi pada {host}{path} (HTTP {status}).")
    return location.netloc


def access_required(host, path, team):
    require(access_team(host, path) == team, f"Team Access berbeda pada {host}{path}.")


def access_read(host, path, headers):
    status, response_headers, data = access_request(host, path, headers)
    require(status == 200, f"Readback Service Auth belum terverifikasi pada {host}{path} (HTTP {status}).")
    return response_headers, data


def verify_host(host, team, access, entries):
    for name, expected in entries.items():
        if name == "_headers":
            continue
        path = {"index.html": "/", "404.html": "/rute-verifikasi-gt2-tidak-ada"}.get(name, "/" + name)
        access_required(host, path, team)
        status, headers, data = access_request(host, path, access)
        require(status == (404 if name == "404.html" else 200) and hash_bytes(data) == expected,
                "Artefak live berbeda dari hash review.")
        require(all(headers.get(key) == value for key, value in CSP.items()), "Header artefak live tidak sesuai.")
    access_required(host, "/index.html", team)
    access_required(host, "/_headers", team)
    status, _, data = access_request(host, "/_headers", access)
    require(status == 404 and hash_bytes(data) == entries["404.html"], "File _headers dapat diakses langsung.")


def cloudflare(account, token, path="", method="GET", allow_missing=False, *, project=PROJECT):
    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/pages/projects/{project}{path}"
    status, _, body = request(url, {"Authorization": f"Bearer {token}"}, method)
    if allow_missing and status == 404:
        return None
    require(status == 200, f"Cloudflare Pages API mengembalikan HTTP {status}.")
    document = json.loads(body)
    require(document.get("success") is True, "Cloudflare Pages API menolak verifikasi.")
    return document["result"]


def github(token, path):
    url = f"https://api.github.com/repos/{REPO}{path}"
    status, _, body = request(url, {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"})
    require(status == 200, f"GitHub tidak dapat mengonfirmasi gate (HTTP {status}).")
    return json.loads(body)


def dispatch_commit():
    require(os.environ.get("GITHUB_REPOSITORY") == REPO and os.environ.get("GITHUB_REF") == "refs/heads/main" and
            os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch", "Release memerlukan dispatch eksplisit dari main.")
    commit = os.environ.get("GITHUB_SHA")
    require(matches(SHA, commit) and commit == os.environ.get("GT2_REVIEWED_SHA"), "SHA dispatch harus sama dengan main.")
    return commit


def bootstrap_comment(git_token, issue, evidence_id):
    comments = github(git_token, f"/issues/{issue}/comments?per_page=100")
    require(isinstance(comments, list) and len(comments) < 100, "Daftar komentar bootstrap belum terverifikasi.")
    matches_id = [comment for comment in comments if str(comment.get("id")) == evidence_id]
    require(len(matches_id) == 1 and (matches_id[0].get("user") or {}).get("login") == BOOTSTRAP_OWNER,
            "Komentar bootstrap harus tercatat pada Issue atau PR terkait oleh owner yang disetujui.")
    return matches_id[0]


def load_gate(bootstrap=False, *, from_bootstrap=False):
    evidence_id, git_token = os.environ.get("GT2_RELEASE_EVIDENCE"), os.environ.get("GITHUB_TOKEN")
    require(matches(r"[1-9][0-9]*", evidence_id) and git_token, "ID komentar bukti release diperlukan.")
    if bootstrap or from_bootstrap:
        evidence = bootstrap_comment(git_token, 41, evidence_id)
    else:
        evidence = github(git_token, f"/issues/comments/{evidence_id}")
        require(evidence["issue_url"] == f"https://api.github.com/repos/{REPO}/issues/41" and
                evidence["author_association"] in ("OWNER", "MEMBER"), "Bukti harus berasal dari pemilik atau anggota organisasi pada Issue #41.")
    attested = re.fullmatch(r"GT2 private release evidence\s+```json\s+(.+?)\s+```\s*", evidence["body"], re.DOTALL)
    require(attested, "Bukti Issue #41 harus mengikuti format gate.")
    gate = json.loads(attested[1])
    require(isinstance(gate, dict) and gate.get("project") == PROJECT and gate.get("branch") == BRANCH,
            "Bukti Issue #41 tidak cocok dengan target.")
    require(dispatch_commit() == gate.get("commit"), "SHA dispatch, main, dan gate harus sama.")
    require(matches(SHA, gate.get("reviewedHead")) and matches(SHA, gate.get("reviewedBase")) and
            type(gate.get("reviewPr")) is int and gate["reviewPr"] > 0 and
            type(gate.get("reviewComment")) is int and gate["reviewComment"] > 0, "Referensi review independen diperlukan.")
    digests = ("canary",) if bootstrap else ("candidate", "withdrawal")
    require(all(matches(DIGEST, gate.get(key)) for key in digests) and
            matches(ID, gate.get("stableDeployment")) and
            (gate.get("previousPreviewDeployment") == "none" or matches(ID, gate.get("previousPreviewDeployment"))),
            "Hash artefak, ID rollback stabil, dan status alias sebelum release diperlukan.")
    require(all(matches(r"[1-9][0-9]*", os.environ.get(key)) for key in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT")),
            "Identitas run GitHub diperlukan.")
    require(gate.get("accessTeam") == ACCESS_TEAM and matches(ASSET, gate.get("stableAsset")) and
            gate.get("freePlan") is True and gate.get("wildcardPreviewAccess") is True, "Bukti Free dan Access GT2 diperlukan.")
    if bootstrap or gate.get("bootstrapCandidate") is True:
        require(gate.get("staticDirectUploadFree") is True and gate.get("costSources") == BOOTSTRAP_COST_SOURCES and
                gate.get("bootstrapApproval") == 7351035219 and "freeRemaining" not in gate,
                "Bukti Direct Upload statis tanpa biaya wajib tersedia untuk bootstrap.")
        if bootstrap:
            require(gate.get("bootstrap") is True and gate["previousPreviewDeployment"] == "none",
                    "Bootstrap hanya untuk alias preview yang belum ada.")
        else:
            require(matches(ID, gate.get("previousPreviewDeployment")) and preview_host(gate.get("protectedPreview")) and
                    matches(DIGEST, gate.get("canary")), "Bukti immutable dan hash bootstrap diperlukan.")
    else:
        require(preview_host(gate.get("protectedPreview")) and matches(ASSET, gate.get("previewAsset")) and
                type(gate.get("freeRemaining")) is int and gate["freeRemaining"] >= 2,
                "Bukti preview dan kapasitas Direct Upload diperlukan.")
    now = datetime.now(timezone.utc)
    expiry = datetime.fromisoformat(gate["expiresAt"])
    require(expiry.tzinfo is not None and now < expiry <= now + timedelta(hours=24), "Gate harus berlaku maksimal 24 jam.")
    return gate


def prepare(candidate, destination, *, license_name="licenses/NOBLE-HASHES.txt"):
    approved = manifest(candidate, license_name=license_name)
    print(f"Kandidat SHA-256 {manifest_digest(approved)}")
    destination.mkdir(parents=True, exist_ok=False)
    shutil.copyfile(candidate / "_headers", destination / "_headers")
    shutil.copyfile(ROOT / "withdrawal.html", destination / "index.html")
    shutil.copyfile(candidate / "404.html", destination / "404.html")
    print(f"Rollback SHA-256 {manifest_digest(manifest(destination, withdrawal=True))}")


def pages_credentials():
    account, token = os.environ.get("CLOUDFLARE_ACCOUNT_ID"), os.environ.get("CLOUDFLARE_API_TOKEN")
    require(matches(r"[0-9a-f]{32}", account) and token, "Kredensial Cloudflare Pages pada Actions diperlukan.")
    return account, token


def stable_deployment(project):
    canonical = project.get("canonical_deployment") or {}
    require(project.get("name") == PROJECT and project.get("subdomain") == HOST and project.get("source") is None and
            type(project.get("production_branch")) is str and project["production_branch"] != BRANCH and
            canonical.get("environment") == "production" and matches(ID, canonical.get("id")),
            "Proyek Direct Upload atau deployment produksi yang diharapkan tidak ditemukan.")
    return canonical["id"]


def preflight(candidate, _unused):
    dispatch_commit()
    account, token = pages_credentials()
    access = access_credentials()
    stable = stable_deployment(cloudflare(account, token))
    print(f"Cloudflare Pages terautentikasi untuk target Direct Upload. Deployment stabil {stable}.")
    rollback = cloudflare(account, token, f"/deployments/{stable}")
    require(rollback.get("id") == stable and rollback.get("environment") == "production" and
            (rollback.get("latest_stage") or {}).get("status") == "success", "Deployment produksi untuk rollback belum terverifikasi.")
    print(f"Deployment produksi {stable} tersedia dan berstatus sukses sebagai acuan rollback.")
    entries = manifest(candidate)
    previews = cloudflare(account, token, "/deployments?" + urlencode({"env": "preview", "per_page": 25}))
    immutable = None
    for preview in previews:
        location = urlsplit(preview.get("url") or "")
        if (preview.get("environment") == "preview" and (preview.get("latest_stage") or {}).get("status") == "success" and
                location.scheme == "https" and preview_host(location.netloc) and location.path in ("", "/")):
            immutable = location.netloc
            break
    if immutable is None:
        print("Preview sukses dengan host immutable belum ditemukan.")
    routes = [(HOST, "/"), (HOST, "/index.html"), (ALIAS, "/"), (ALIAS, "/index.html"), (ALIAS, "/_headers")]
    routes.extend((ALIAS, "/" + name) for name in entries if name.startswith(("assets/", "licenses/")))
    failed = immutable is None

    def probe(host, path, operation):
        nonlocal failed
        try:
            return operation(host, path)
        except GateError as error:
            failed = True
            print(error)
        except OSError:
            failed = True
            print(f"Akses jaringan belum terverifikasi pada {host}{path}.")

    def anonymous(host, path):
        access_required(host, path, ACCESS_TEAM)
        print(f"Access anonim ditolak pada {host}{path}.")

    def authenticated(host, path):
        _, data = access_read(host, path, access)
        print(f"Readback Service Auth berhasil pada {host}{path}.")
        return data

    for host, path in routes:
        probe(host, path, anonymous)
    for host in (HOST, immutable) if immutable else (HOST,):
        if host != HOST:
            probe(host, "/", anonymous)
        data = probe(host, "/", authenticated)
        if data is None:
            continue
        assets = sorted(set(re.findall(rb'''(?:src|href)=["']/(''' + ASSET.encode() + rb''')["']''', data)))
        if not assets:
            failed = True
            print(f"Aset langsung yang diizinkan tidak ditemukan pada {host}/.")
        for asset in assets:
            path = "/" + asset.decode("ascii")
            probe(host, path, anonymous)
            probe(host, path, authenticated)
    require(not failed, "Proteksi Access atau readback belum terverifikasi untuk seluruh rute.")
    print("Kuota Direct Upload akun dan host immutable kandidat baru masih memerlukan verifikasi rilis.")


def first_bootstrap_attempt(git_token, job_name):
    require(os.environ.get("GITHUB_RUN_ATTEMPT") == "1", "Bootstrap tidak boleh dijalankan ulang.")
    runs = github(git_token, "/actions/workflows/gt2-layout4-private.yml/runs?event=workflow_dispatch&per_page=100")
    require(runs["total_count"] == len(runs["workflow_runs"]), "Riwayat bootstrap belum dapat diverifikasi sepenuhnya.")
    for run in runs["workflow_runs"]:
        if str(run["id"]) == os.environ["GITHUB_RUN_ID"]:
            continue
        jobs = github(git_token, f"/actions/runs/{int(run['id'])}/jobs?filter=all&per_page=100")
        require(jobs["total_count"] == len(jobs["jobs"]), "Riwayat job bootstrap belum terverifikasi sepenuhnya.")
        attempted = [job for job in jobs["jobs"] if job["name"] == job_name and job.get("conclusion") != "skipped" and
                     job.get("status") not in ("queued", "waiting", "pending", "requested")]
        # The reviewed logs of these exact jobs show rejection before any Cloudflare call.
        if (job_name == BOOTSTRAP_JOB and len(attempted) == 1 and attempted[0].get("conclusion") == "failure" and
                PREWRITE_REJECTIONS.get(run["id"]) == (run.get("head_sha"), attempted[0].get("id"))):
            continue
        require(not attempted, "Percobaan bootstrap sebelumnya ditemukan.")


def verified_bootstrap_run(git_token, message, commit):
    recorded = re.fullmatch(re.escape(BOOTSTRAP) + r" ([1-9][0-9]*)/1", message or "")
    require(recorded, "Identitas CI pada deployment canary tidak sah.")
    path = f"/actions/runs/{recorded[1]}"
    run = github(git_token, path)
    require(run.get("head_sha") == commit and run.get("event") == "workflow_dispatch" and
            run.get("path") == ".github/workflows/gt2-layout4-private.yml", "Run canary berbeda dari review.")
    jobs = github(git_token, path + "/attempts/1/jobs?per_page=100")
    canary_jobs = [job for job in jobs["jobs"] if job["name"] == BOOTSTRAP_JOB]
    require(jobs["total_count"] == len(jobs["jobs"]) and len(canary_jobs) == 1 and
            canary_jobs[0]["conclusion"] == "success", "Preflight dan readback canary belum lulus CI.")


def deploy(candidate, withdrawal, *, bootstrap=False, from_bootstrap=False):
    gate = load_gate(bootstrap=bootstrap, from_bootstrap=from_bootstrap) if bootstrap or from_bootstrap else load_gate()
    require((gate.get("bootstrapCandidate") is True) == from_bootstrap, "Mode publikasi dan bukti bootstrap tidak cocok.")
    approved = canary_manifest(candidate) if bootstrap else manifest(candidate)
    fallback = {} if bootstrap else manifest(withdrawal, withdrawal=True)
    require(manifest_digest(approved) == gate["canary" if bootstrap else "candidate"] and
            (bootstrap or manifest_digest(fallback) == gate["withdrawal"]),
            "Hash kandidat atau rollback berbeda dari gate.")
    account, token = pages_credentials()
    access = access_credentials()
    git_token = os.environ.get("GITHUB_TOKEN")
    require(git_token, "Kredensial GitHub diperlukan untuk verifikasi gate.")
    commit = gate["commit"]
    run = f"{os.environ['GITHUB_RUN_ID']}/{os.environ['GITHUB_RUN_ATTEMPT']}"
    review_message, withdraw_message = (f"{message} {run}" for message in (REVIEW, WITHDRAW))
    require(github(git_token, "/git/ref/heads/main")["object"]["sha"] == commit, "Main telah berubah sejak dispatch.")
    pr = github(git_token, f"/pulls/{gate['reviewPr']}")
    require(pr["merged"] is True and pr["base"]["ref"] == "main" and pr["merge_commit_sha"] == commit and
            pr["head"]["sha"] == gate["reviewedHead"], "PR dan head yang direview harus cocok dengan commit merge.")
    merged = github(git_token, f"/git/commits/{commit}")
    require([parent["sha"] for parent in merged["parents"]] == [gate["reviewedBase"], gate["reviewedHead"]] and
            merged["message"].startswith("[CF-Pages-Skip]"), "Induk commit merge dan prefiks Pages berbeda dari review.")
    if bootstrap or from_bootstrap:
        review = bootstrap_comment(git_token, gate["reviewPr"], str(gate["reviewComment"]))
    else:
        review = github(git_token, f"/issues/comments/{gate['reviewComment']}")
        require(review["issue_url"].endswith(f"/issues/{gate['reviewPr']}") and
                review["author_association"] in ("OWNER", "MEMBER", "COLLABORATOR"), "Asal catatan review tidak cocok.")
    require(all(value in review["body"] for value in (gate["reviewedHead"], gate["reviewedBase"], "GT2 independent review: pass")),
            "Catatan review independen yang cocok diperlukan.")

    def pages(path="", method="GET", allow_missing=False):
        return cloudflare(account, token, path, method, allow_missing)

    def stable():
        require(stable_deployment(pages()) == gate["stableDeployment"],
                "Target Direct Upload atau deployment stabil berbeda dari gate.")
        if bootstrap or from_bootstrap:
            production = pages(f"/deployments/{gate['stableDeployment']}")
            require(production.get("id") == gate["stableDeployment"] and production.get("environment") == "production" and
                    (production.get("latest_stage") or {}).get("status") == "success", "Acuan rollback produksi belum terverifikasi.")

    def protected(host, asset):
        for path in ("/", "/" + asset):
            access_required(host, path, gate["accessTeam"])
            access_read(host, path, access)

    def list_preview():
        previews = []
        for page in range(1, 5):
            batch = pages("/deployments?" + urlencode({"env": "preview", "per_page": 25, "page": page}))
            previews.extend(batch)
            if len(batch) < 25:
                return previews
        raise GateError("Daftar preview melampaui batas verifikasi.")

    def find(previous, message, *, require_active=True):
        for _ in range(8):
            matches_run = []
            for item in list_preview():
                info = item.get("deployment_trigger", {}).get("metadata", {})
                if (item.get("id") not in previous and item.get("environment") == "preview" and
                        info.get("branch") == BRANCH and info.get("commit_hash") == commit and info.get("commit_message") == message):
                    matches_run.append(item)
            require(len(matches_run) <= 1, "Deployment baru tidak dapat diidentifikasi dengan unik.")
            if matches_run:
                item = matches_run[0]
                stage = item.get("latest_stage") or {}
                active = stage.get("name") == "deploy" and stage.get("status") == "success" and owns_alias(item)
                terminal = stage.get("status") in ("success", "failure", "canceled")
                if not (active if require_active else terminal):
                    time.sleep(5)
                    continue
                location = urlsplit(item.get("url", ""))
                require(matches(ID, item.get("id")) and location.scheme == "https" and
                        preview_host(location.netloc) and location.path in ("", "/"),
                        "Identitas deployment preview tidak sah.")
                return item["id"], location.netloc
            time.sleep(5)
        raise GateError("Deployment preview baru belum terverifikasi.")

    def upload(directory, message, previous=None):
        stable()
        if previous is None:
            previous = {item["id"] for item in list_preview()}
        args = [str(ROOT / "node_modules/.bin/wrangler"), "pages", "deploy", str(directory),
                "--project-name", PROJECT, "--branch", BRANCH, "--commit-hash", commit, "--commit-message", message,
                "--force"]  # Keep Wrangler on Pages if the project disappears. Non-interactive mode forbids creation.
        result = subprocess.run(args, cwd="/tmp", env={
            "PATH": os.environ["PATH"], "CI": "true", "CLOUDFLARE_ACCOUNT_ID": account,
            "CLOUDFLARE_API_TOKEN": token, "WRANGLER_SEND_METRICS": "false", "WRANGLER_WRITE_LOGS": "false",
        }, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False, timeout=120)
        require(result.returncode == 0, "Wrangler gagal. Periksa deployment sebelum mencoba lagi.")
        return find(previous, message)

    stable()
    protected(HOST, gate["stableAsset"])
    paths = ("/", "/index.html", "/_headers", "/canary.css") if bootstrap else (
        "/", "/index.html", "/_headers", *("/" + name for name in approved if name.startswith(("assets/", "licenses/"))))
    for path in paths:
        access_required(ALIAS, path, gate["accessTeam"])
    previews = list_preview()
    aliases = [item["id"] for item in previews if owns_alias(item)]
    expected_aliases = [] if gate["previousPreviewDeployment"] == "none" else [gate["previousPreviewDeployment"]]
    require(aliases == expected_aliases, "Deployment yang memegang alias berbeda dari gate.")
    previous = {item["id"] for item in previews}
    deployment = None
    canary_id = None
    if bootstrap:
        require(not any((item.get("deployment_trigger", {}).get("metadata") or {}).get("branch") == BRANCH for item in previews),
                "Cabang preview pernah dipakai. Bootstrap dihentikan.")
        first_bootstrap_attempt(git_token, BOOTSTRAP_JOB)
    elif from_bootstrap:
        first_bootstrap_attempt(git_token, BOOTSTRAP_PUBLISH_JOB)
        canary = canary_manifest(ROOT / "canary")
        require(manifest_digest(canary) == gate["canary"], "Hash canary berbeda dari review.")
        prior = next(item for item in previews if item["id"] == gate["previousPreviewDeployment"])
        metadata = prior.get("deployment_trigger", {}).get("metadata") or {}
        require((prior.get("url") or "").rstrip("/") == f"https://{gate['protectedPreview']}" and
                prior.get("environment") == "preview" and (prior.get("latest_stage") or {}).get("status") == "success" and
                metadata.get("branch") == BRANCH and metadata.get("commit_hash") == commit,
                "Deployment sebelumnya bukan canary yang disetujui.")
        verified_bootstrap_run(git_token, metadata.get("commit_message"), commit)
        verify_host(gate["protectedPreview"], gate["accessTeam"], access, canary)
        verify_host(ALIAS, gate["accessTeam"], access, canary)
        canary_id = prior["id"]
    else:
        protected(gate["protectedPreview"], gate["previewAsset"])
    for item in previews:
        metadata = item.get("deployment_trigger", {}).get("metadata") or {}
        require(item["id"] == canary_id or metadata.get("commit_hash") != commit or metadata.get("branch") != BRANCH,
                "Gate commit ini sudah pernah dipakai pada cabang preview.")
    require(datetime.now(timezone.utc) < datetime.fromisoformat(gate["expiresAt"]), "Gate kedaluwarsa sebelum upload.")
    if bootstrap:
        deployment = upload(candidate, f"{BOOTSTRAP} {run}", previous)
        verify_host(deployment[1], gate["accessTeam"], access, approved)
        verify_host(ALIAS, gate["accessTeam"], access, approved)
        stable()
        print(f"Bootstrap statis terverifikasi. Deployment {deployment[0]} pada {deployment[1]}.")
        return
    try:
        deployment = upload(candidate, review_message, previous)
        verify_host(deployment[1], gate["accessTeam"], access, approved)
        verify_host(ALIAS, gate["accessTeam"], access, approved)
        stable()
    except (GateError, OSError, subprocess.TimeoutExpired, ValueError, KeyError):
        try:
            if deployment is None:
                deployment = find(previous, review_message, require_active=False)
                if from_bootstrap:
                    current = pages(f"/deployments/{deployment[0]}")
                    require(owns_alias(current) or (current.get("latest_stage") or {}).get("status") == "success",
                            "Provider menolak kandidat sebelum alias berpindah.")
            stable()
            rollback = upload(withdrawal, withdraw_message)
            path = f"/deployments/{deployment[0]}"
            failed = pages(path, allow_missing=True)
            if failed is not None:
                require(not owns_alias(failed), "Alias belum berpindah dari deployment yang gagal.")
                pages(path + "?force=false", "DELETE")
                require(pages(path, allow_missing=True) is None, "Deployment gagal masih ada.")
            verify_host(ALIAS, gate["accessTeam"], access, fallback)
            verify_host(rollback[1], gate["accessTeam"], access, fallback)
            stable()
        except (GateError, OSError, subprocess.TimeoutExpired, ValueError, KeyError):
            raise GateError("Publikasi gagal. Status rollback memerlukan pemeriksaan owner.") from None
        raise GateError("Verifikasi gagal. Alias ditarik dan deployment gagal telah dihapus.") from None
    print(f"Preview privat terverifikasi. Deployment {deployment[0]}.")


if __name__ == "__main__":
    try:
        action, candidate_arg, withdrawal_arg = sys.argv[1:]
        candidate_dir, withdrawal_dir = map(lambda value: Path(value).resolve(), (candidate_arg, withdrawal_arg))
        modes = {"prepare": prepare, "preflight": preflight, "publish": deploy,
                 "bootstrap": lambda candidate, withdrawal: deploy(candidate, withdrawal, bootstrap=True),
                 "publish-bootstrap": lambda candidate, withdrawal: deploy(candidate, withdrawal, from_bootstrap=True)}
        require(action in modes, "Mode release tidak sah.")
        modes[action](candidate_dir, withdrawal_dir)
    except (GateError, ValueError, KeyError, OSError, subprocess.TimeoutExpired) as error:
        # OS, JSON and subprocess error strings can contain sensitive input.
        print(str(error) if isinstance(error, GateError) else "Input release tidak sah atau verifikasi tidak tersedia.", file=sys.stderr)
        sys.exit(1)
