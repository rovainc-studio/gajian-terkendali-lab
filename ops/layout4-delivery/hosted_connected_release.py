"""Artifacts and gates for the first private Hosted Connected deployment."""

from datetime import timedelta
import os
from pathlib import Path
import secrets
import sys
from urllib.parse import urlsplit

import daily_release as daily
import product_qc_release as qc
import release as common
from release import GateError, require

BRANCH = "connected-private"
HOST = f"{BRANCH}.{common.HOST}"
ORIGIN = f"https://{HOST}"
PRODUCT_QC_ID = "70ed9d37-b851-43c2-a37a-e3f77eaa77a8"
WORKFLOW = "gt2-hosted-connected.yml"
JOB = "Publish Hosted Connected Alpha"
HEADERS_PATH = common.ROOT / "../../alpha/_headers"
ASSET = r"assets/(?:index|hosted-app)-[A-Za-z0-9_-]+\.(?:css|js)"


def manifest(directory):
    require(directory.is_dir() and not directory.is_symlink(), "Direktori artefak tidak sah.")
    paths = list(directory.rglob("*"))
    require(all(not path.is_symlink() for path in paths), "Artefak memuat symlink.")
    require({path.relative_to(directory).as_posix() for path in paths if path.is_dir()} == {"assets", "licenses"},
            "Direktori Hosted Connected tidak cocok.")
    files = {path.relative_to(directory).as_posix(): path for path in paths if path.is_file()}
    fixed = {"_headers", "404.html", "index.html", daily.LICENSE}
    assets = files.keys() - fixed
    require(fixed <= files.keys() and len(assets) == 4 and all(common.matches(ASSET, name) for name in assets) and
            all(sum(name.startswith(f"assets/{prefix}-") and name.endswith(f".{extension}") for name in assets) == 1
                for prefix in ("index", "hosted-app") for extension in ("css", "js")),
            "Daftar aset Hosted Connected tidak cocok.")
    require(files["_headers"].read_bytes() == HEADERS_PATH.read_bytes(), "Header Connected berbeda dari yang direview.")
    require(all(path.stat().st_size <= 1_000_000 for path in files.values()), "Berkas terlalu besar.")
    sources = b"".join(files[name].read_bytes() for name in assets if name.endswith(".js"))
    require(ORIGIN.encode() in sources and b"accounts.google.com/gsi/client" in sources and
            b"_layout4_connected/" not in sources and b"localhost:5173" not in sources and b"sourceMappingURL" not in sources,
            "Bundle tidak sesuai profil Hosted Connected.")
    return {name: common.hash_bytes(path.read_bytes()) for name, path in files.items()}


def authorize(token, commit, digest):
    owner = daily.owner_comment(token, qc.input_id("GT2_HOSTED_AUTHORIZATION"))
    record = daily.record(owner, "GT2 Hosted Connected Alpha authorization")
    pr_number = qc.input_id("GT2_HOSTED_REVIEW_PR")
    review_id = qc.input_id("GT2_HOSTED_REVIEW")
    require(record == {"project": common.PROJECT, "branch": BRANCH, "origin": ORIGIN, "candidate": commit,
                       "manifestSha256": digest, "candidatePosts": 1, "googleSmokeRuns": 1,
                       "scope": "drive.file", "data": "fictional", "additionalCostIdr": 0} and
            all(type(record[key]) is int for key in ("candidatePosts", "googleSmokeRuns", "additionalCostIdr")),
            "Otorisasi Hosted Connected tidak cocok dengan kandidat.")
    note = daily.issue_comment(token, pr_number, review_id)
    require(daily.is_owner(note) or note.get("author_association") in ("OWNER", "MEMBER", "COLLABORATOR"),
            "Identitas pencatat review tidak sah.")
    review = daily.record(note, "GT2 Hosted Connected independent review pass")
    pr = common.github(token, f"/pulls/{pr_number}")
    merge = common.github(token, f"/git/commits/{commit}")
    head = common.github(token, f"/git/commits/{pr['head']['sha']}")
    parents = [parent["sha"] for parent in merge["parents"]]
    require(pr["merged"] is True and pr["merge_commit_sha"] == commit and pr["base"]["ref"] == "main" and
            pr["head"]["repo"]["full_name"] == common.REPO and merge["message"].startswith("[CF-Pages-Skip]") and
            len(parents) == 2 and parents[1] == pr["head"]["sha"] and merge["tree"]["sha"] == head["tree"]["sha"] and
            review == {"reviewedHead": parents[1], "reviewedBase": parents[0], "candidateManifest": digest},
            "SHA, manifest atau review Hosted Connected tidak cocok.")
    reviewed = daily.timestamp(note["created_at"])
    require(reviewed <= daily.timestamp(owner["created_at"]) <= daily.now(),
            "Otorisasi harus tercatat setelah review.")
    return reviewed + timedelta(hours=24)


def verify_private(host, path):
    require(host == HOST or common.preview_host(host), "Host verifikasi di luar branch.")
    status, headers, _ = common.request(f"https://{host}{path}")
    target = urlsplit(headers.get("Location", ""))
    require(status in (302, 303) and target.scheme == "https" and target.netloc == common.ACCESS_TEAM and
            target.path == f"/cdn-cgi/access/login/{host}", f"Access tidak terverifikasi pada {host}{path}.")


class Target(qc.Target):
    branch = BRANCH
    alias = HOST

    def reference(self, previews):
        super().reference(previews)
        qc_items = [item for item in previews if daily.owns(item, daily.PRODUCT_QC_ALIAS)]
        require(len(qc_items) == 1 and qc_items[0].get("id") == PRODUCT_QC_ID and
                daily.deployment_info(qc_items[0]).get("branch") == qc.BRANCH and
                (qc_items[0].get("latest_stage") or {}).get("status") == "success", "Acuan Product QC berubah.")


def unused(previews):
    require(not any(daily.owns(item, HOST) or daily.deployment_info(item).get("branch") == BRANCH for item in previews),
            "Cabang Connected sudah pernah digunakan.")


def live(token, commit, entries):
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == commit, "Main berubah.")
    daily.cost_sources(token, {"freePlanEvidence": daily.FREE_PLAN, "githubBudgetEvidence": daily.GITHUB_BUDGET})
    daily.owner_source(token, qc.WILDCARD_EVIDENCE, (f"*.{common.HOST}", "blank Path (all paths)"))
    service = Target(*common.pages_credentials(), common.access_credentials())
    window = qc.input_id("GT2_HOSTED_ACCESS_WINDOW") if os.environ.get("GT2_HOSTED_ACCESS_WINDOW") else None
    require(min(service.pages_expiry(), service.access_expiry(token, window)) >= daily.now() + daily.WINDOW,
            "Jendela kredensial tidak cukup.")
    service.stable(daily.STABLE_ASSET)
    daily.old_preview(service.auth)
    daily.verified_asset(daily.ALIAS, "/", service.auth, verify_headers=True)
    daily.verified_asset(daily.PRODUCT_QC_ALIAS, "/", service.auth, verify_headers=True)
    previews = service.previews()
    service.reference(previews)
    unused(previews)
    wildcard = f"{secrets.token_hex(4)}.{common.HOST}"
    for path in qc.access_paths(entries):
        verify_private(HOST, path)
        verify_private(wildcard, path)
    print("Direct Upload, wildcard Access, Service Auth, dua preview stabil dan bukti Rp0 terverifikasi.", flush=True)
    return service, previews


def verify_live(service, deployment, entries):
    require(qc.aliases(deployment) == {HOST} and (deployment.get("latest_stage") or {}).get("status") == "success",
            "Alias Hosted Connected tidak terikat ke deployment yang berhasil.")
    immutable = daily.deployment_host(deployment)
    expected_headers = dict(line.strip().split(": ", 1) for line in HEADERS_PATH.read_text().splitlines()[1:])
    for host in (HOST, immutable):
        for path in qc.access_paths(entries):
            verify_private(host, path)
            # Pages may canonicalize /index.html to /. Check its protection separately from the served bytes.
            if path == "/index.html":
                continue
            file_name = {"/": "index.html", "/rute-verifikasi-gt2-tidak-ada": "404.html",
                         "/_headers": "404.html"}.get(path, path[1:])
            status, headers, contents = common.request(f"https://{host}{path}", service.auth)
            require(status == (404 if file_name == "404.html" else 200) and common.hash_bytes(contents) == entries[file_name] and
                    (path == "/_headers" or all(headers.get(key) == value for key, value in expected_headers.items())),
                    f"Byte, respons atau header berbeda pada {host}{path}.")
    service.production()
    previews = service.previews()
    service.reference(previews)
    require([item["id"] for item in previews if daily.owns(item, HOST)] == [deployment["id"]], "Alias Connected berubah.")
    print(f"Hosted Connected terverifikasi. Deployment {deployment['id']}. {ORIGIN}/")


def main(mode, directory, expected=None):
    entries = manifest(directory)
    digest = common.manifest_digest(entries)
    if mode == "manifest":
        print(digest)
        return
    require(mode in ("preflight", "publish") and digest == expected, "Mode atau hash artefak tidak sah.")
    commit = common.dispatch_commit()
    token = os.environ.get("GITHUB_TOKEN")
    require(token, "Token GitHub Actions diperlukan.")
    if mode == "publish":
        review_deadline = authorize(token, commit, digest)
        require(daily.now() + daily.WINDOW <= review_deadline, "Jendela review tidak cukup.")
        run = os.environ.get("GITHUB_RUN_ID")
        require(common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
                "Publish memerlukan dispatch baru.")
        daily.once(token, commit, run, workflow=WORKFLOW, job=JOB, all_commits=True)
    service, previous = live(token, commit, entries)
    if mode == "publish":
        require(daily.now() + daily.WINDOW <= review_deadline, "Jendela review tidak cukup.")
        require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == commit, "Main berubah selama preflight.")
        service.production()
        current = service.previews()
        service.reference(current)
        unused(current)
        baseline = {item["id"] for item in previous}
        require({item["id"] for item in current} == baseline, "Daftar preview berubah selama preflight.")
        deployment = service.upload(directory, baseline, commit, f"GT2 Hosted Connected {run}")
        verify_live(service, deployment, entries)


if __name__ == "__main__":
    try:
        mode, directory, *expected = sys.argv[1:]
        main(mode, Path(directory), *(expected or [None]))
    except (OSError, GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, GateError) else "Input atau hasil verifikasi tidak sah.", file=sys.stderr)
        sys.exit(1)
