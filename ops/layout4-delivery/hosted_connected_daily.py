"""One reviewed static update, preserving the PR #118 rollback and existing candidates."""

from datetime import timedelta
import json
import os
from pathlib import Path
import sys
import time
from urllib.parse import urlsplit

import hosted_session_release as session
from hosted_session_rollback import EXPECTED as RETAINED
from hosted_connected_release import common, daily, qc, require

hosted = session.hosted
JOB = "Update Hosted Connected final visual"
PREVIOUS = "4dc3d3cf-d49e-4868-be63-5111f45b8108"
PREVIOUS_COMMIT = "b53b097044aa71de82093fb93fc8d4ae58791b5d"
PREVIOUS_MANIFEST = "c1ea379875abf0c7ea03a2c38e1e58891bf4778ed10fd8c1077267beb65c7434"
EXPECTED = RETAINED | {
    "3ecb0676-8e19-4e92-a11d-bf0152e0e697", "2625c927-a4c1-447f-bda4-2d7bc003524b", PREVIOUS,
}
PREVIOUS_ENTRIES = {name: session.PREVIOUS_ENTRIES[name] for name in (
    "404.html", "_headers", daily.LICENSE, "assets/hosted-app-BO93X1bU.css",
)} | {
    "index.html": "1fdd5546b675bc3afef8bd5c071ccabe936e3357449318a07bd784aa07ae1d7a",
    "assets/index-ZJRo9OK5.js": "b65bef77b62d9b3faed7688f8908263a823dd12127dc08426075af87038f065f",
    "assets/index-DRQEeIo5.css": "23cd3c20af49fe8d3338d1a16bf08c17322d48deac40883e38fc7ad0a227f70c",
    "assets/hosted-app-VeVH5-Mw.js": "462b718677bf2d73cf54775cd00d4d4fe326a1022d0e5b1e54a0f499922f10ea",
}


def previous(service, deployments, *, canonical):
    require(common.manifest_digest(PREVIOUS_ENTRIES) == PREVIOUS_MANIFEST, "Manifest rollback PR #118 berubah.")
    prior = [item for item in deployments if item["id"] == PREVIOUS]
    require(len(prior) == 1, "Deployment rollback PR #118 tidak tersedia.")
    info = daily.deployment_info(prior[0])
    require((info.get("branch"), info.get("commit_hash"), info.get("commit_message")) ==
            (hosted.BRANCH, PREVIOUS_COMMIT, "GT2 Hosted Connected PR 118 48690751015"),
            "Metadata rollback PR #118 berbeda.")
    immutable = hosted.deployment_host(prior[0])
    hosted.verify_content(service, (hosted.HOST, immutable) if canonical else (immutable,), PREVIOUS_ENTRIES)


def canonical_app(app):
    names = [app.get("domain"), *(app.get("self_hosted_domains") or [])]
    names.extend(destination.get("uri") for destination in app.get("destinations") or [] if isinstance(destination, dict))
    for name in names:
        if isinstance(name, str):
            url = urlsplit(name if "://" in name else "//" + name)
            if url.hostname == hosted.HOST and url.path in ("", "/", "/*", "/auth/*", "/auth/health"):
                return True
    return False


def inspect_access_audience(service):
    """Compare current metadata when readable, emitting neither secrets nor application IDs."""
    status, _, response = common.request(
        f"https://api.cloudflare.com/client/v4/accounts/{service.account}/access/apps?per_page=50",
        {"Authorization": f"Bearer {service.token}"},
    )
    if status != 200:
        print(f"Access AUD metadata tidak tersedia (HTTP {status}).", flush=True)
        return
    document = json.loads(response)
    apps = document.get("result")
    if document.get("success") is not True or not isinstance(apps, list) or len(apps) >= 50:
        print("Inventaris aplikasi Access tidak lengkap.", flush=True)
        return
    exact = [app for app in apps if canonical_app(app)]
    production = (service.pages().get("deployment_configs") or {}).get("production") or {}
    audience = ((production.get("env_vars") or {}).get("GT2_ACCESS_AUD") or {}).get("value")
    matches = sum(app.get("aud") == audience for app in exact) if audience else None
    print(f"Aplikasi Access canonical cocok={len(exact)}; jumlah AUD Production cocok={matches}.", flush=True)


def preflight(service, token, entries):
    previous(service, session.inventory(service, PREVIOUS, EXPECTED), canonical=True)
    window = qc.input_id("GT2_HOSTED_ACCESS_WINDOW")
    require(min(service.pages_expiry(), service.access_expiry(token, window)) >= daily.now() + daily.WINDOW,
            "Jendela kredensial tidak cukup.")
    hosted.check_legacy(service)
    wildcard = f"{hosted.secrets.token_hex(4)}.{hosted.HOST}"
    for host in (hosted.HOST, wildcard):
        for path in qc.access_paths(entries):
            hosted.verify_private(host, path)
    session.verify_auth_access((hosted.HOST, wildcard))
    hosted.verify_empty_origin(wildcard, service.auth)
    print("Preflight statis lulus. Access, Rp0 dan rollback PR #118 terverifikasi.", flush=True)


def postflight(service, deployment, entries):
    immutable = hosted.deployment_host(deployment)
    hosted.verify_content(service, (immutable,), entries)
    for attempt in range(3):
        try:
            hosted.verify_content(service, (hosted.HOST,), entries)
            break
        except common.GateError:
            if attempt == 2:
                raise
            time.sleep(8)
    session.verify_auth_access((hosted.HOST, immutable))
    for host in (hosted.HOST, immutable):
        status, _, body = common.request(f"https://{host}/auth/state", service.auth)
        require(status == 404 and common.hash_bytes(body) == entries["404.html"], "Kandidat statis masih melayani rute Worker.")
    previous(service, session.inventory(service, deployment["id"], EXPECTED | {deployment["id"]}), canonical=False)
    hosted.check_legacy(service)
    session.inventory(service, deployment["id"], EXPECTED | {deployment["id"]})
    print(f"Postflight statis lulus. Deployment {deployment['id']}. Rollback PR #118 tersedia.", flush=True)


def main(mode, directory, expected):
    entries = hosted.manifest(directory)
    digest = common.manifest_digest(entries)
    require(mode in ("daily-preflight", "daily-update") and digest == expected, "Mode atau manifest statis tidak sah.")
    gate = common.dispatch_commit()
    candidate = os.environ.get("GT2_HOSTED_CANDIDATE")
    token = os.environ.get("GITHUB_TOKEN")
    require(token and candidate == gate and common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate,
            "Main atau SHA kandidat statis berbeda dari dispatch.")
    reviewed = hosted.verify_review(token, candidate, digest, qc.input_id("GT2_HOSTED_REVIEW_PR"), qc.input_id("GT2_HOSTED_REVIEW"))
    deadline = reviewed + timedelta(hours=24)
    require(reviewed <= daily.now() and daily.now() + daily.WINDOW <= deadline, "Jendela review tidak cukup.")
    daily.cost_sources(token, {"freePlanEvidence": hosted.COST_EVIDENCE, "githubBudgetEvidence": hosted.COST_EVIDENCE})
    if mode == "daily-update":
        note = daily.owner_comment(token, qc.input_id("GT2_HOSTED_AUTHORIZATION"))
        record = daily.record(note, "GT2 Hosted Connected daily readiness authorization")
        require(record == {"project": hosted.PROJECT, "branch": hosted.BRANCH, "origin": hosted.ORIGIN,
                           "candidate": candidate, "manifestSha256": digest, "previousDeployment": PREVIOUS,
                           "previousManifestSha256": PREVIOUS_MANIFEST, "candidatePosts": 1, "googleSmokeRuns": 0,
                           "scope": "drive.file", "data": "fictional", "additionalCostIdr": 0} and
                all(type(record[key]) is int for key in ("candidatePosts", "googleSmokeRuns", "additionalCostIdr")) and
                reviewed <= daily.timestamp(note["created_at"]) <= daily.now(), "Otorisasi update statis tidak cocok.")
        run = os.environ.get("GITHUB_RUN_ID")
        require(common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
                "Update statis memerlukan dispatch baru.")
        daily.once(token, candidate, run, workflow=hosted.WORKFLOW, job=JOB, all_commits=True)
    service = session.Target(*common.pages_credentials(), common.access_credentials(), candidate)
    service.retained_deployments = EXPECTED
    preflight(service, token, entries)
    if mode == "daily-preflight":
        try:
            inspect_access_audience(service)
        except (OSError, ValueError, KeyError, TypeError, common.GateError):
            print("Perbandingan AUD Access belum tersedia.", flush=True)
        return
    require(daily.now() + daily.WINDOW <= deadline and common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate,
            "Main atau jendela review berubah.")
    session.inventory(service, PREVIOUS, EXPECTED)
    deployment = service.upload(directory, EXPECTED, candidate, f"GT2 Hosted Connected Final Visual {run}")
    postflight(service, deployment, entries)


if __name__ == "__main__":
    try:
        mode, path, digest = sys.argv[1:]
        main(mode, Path(path), digest)
    except (OSError, common.GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Hasil verifikasi Hosted statis tidak sah.", file=sys.stderr)
        sys.exit(1)
