"""One reviewed static update, preserving the PR #124 rollback and existing candidates."""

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
JOB = "Update Hosted Connected v1.0"
PREVIOUS = "d539c9eb-d786-4930-b09a-37cb986e234f"
PREVIOUS_COMMIT = "227793fbbb854874e87037c035a5bd256692d381"
PREVIOUS_MANIFEST = "122c19823b81ab1bc4bc5005c61614449eb859f3dbf58febf298c50346d924b6"
EXPECTED = RETAINED | {
    "3ecb0676-8e19-4e92-a11d-bf0152e0e697", "2625c927-a4c1-447f-bda4-2d7bc003524b",
    "4dc3d3cf-d49e-4868-be63-5111f45b8108", "9217693d-b130-4170-91a9-5d3219a3b0d0",
    "1799a083-743e-45ea-a17a-ec13860be820", PREVIOUS,
}
PREVIOUS_ENTRIES = {
    "404.html": "7a83e6894605769aa09f52ca9eeb9f4d306106865166a36bda56cb400cf711cf",
    "_headers": "000a18a148b04a3d907bf3b007c2d0de44164c67b79887e8812553afd9c75d55",
    "assets/hosted-app-BIeE7YUs.css": "deb0bd5176e66ec09150760294d340df2fb9b20ab49511b47d0f101bf0fd04d4",
    "assets/hosted-app-uupEQEiO.js": "12b569f3cf016f53a3f46427ce8e991e3ee4d4739e6813bbb45756889dcc44ca",
    "assets/index-DB2q9F2B.css": "bd7454ba7aa1145587902c4174205ff3da3b030198bd36d985d6ed212c223390",
    "assets/index-zun3NceP.js": "453018d0b0bf5a06e202865a8accb15bfe68a3b90cd31394c34477dfbbea07c5",
    "index.html": "c77fd1e92e4a391c48f3ad9667019413860cb50a85bdd09c80607180aeebfdb2",
    "licenses/THIRD-PARTY.txt": "f68fb41c743192a94777fffe19577fb88d0e42454f26d10808303a770e72f272",
}


def previous(service, deployments, *, canonical):
    require(common.manifest_digest(PREVIOUS_ENTRIES) == PREVIOUS_MANIFEST, "Manifest rollback PR #124 berubah.")
    prior = [item for item in deployments if item["id"] == PREVIOUS]
    require(len(prior) == 1, "Deployment rollback PR #124 tidak tersedia.")
    info = daily.deployment_info(prior[0])
    require((info.get("branch"), info.get("commit_hash"), info.get("commit_message")) ==
            (hosted.BRANCH, PREVIOUS_COMMIT, "GT2 Hosted Connected v1.0 48724847200"),
            "Metadata rollback PR #124 berbeda.")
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
    print("Preflight statis lulus. Access, Rp0 dan rollback PR #124 terverifikasi.", flush=True)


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
    print(f"Postflight statis lulus. Deployment {deployment['id']}. Rollback PR #124 tersedia.", flush=True)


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
        # A daily update always targets the dispatch SHA, so historical uploads of another SHA
        # cannot be retries. Check attempt one because later reruns may mask its result.
        daily.once(token, candidate, run, workflow=hosted.WORKFLOW, job=JOB, first_attempt=True)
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
    deployment = service.upload(directory, EXPECTED, candidate, f"GT2 Hosted Connected v1.0 {run}")
    postflight(service, deployment, entries)


if __name__ == "__main__":
    try:
        mode, path, digest = sys.argv[1:]
        main(mode, Path(path), digest)
    except (OSError, common.GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Hasil verifikasi Hosted statis tidak sah.", file=sys.stderr)
        sys.exit(1)
