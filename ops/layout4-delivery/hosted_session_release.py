"""Publish the reviewed Hosted Session candidate once, preserving the static rollback."""

from datetime import timedelta
import os
from pathlib import Path
import sys

import hosted_connected_release as hosted
import hosted_session_manifest as artifact
from hosted_session_readiness import bindings
from hosted_connected_release import common, daily, qc, require

REVIEW_PR = 108
JOB = "Update Hosted Connected with persistent sessions"
PREVIOUS = "06ed0615-e451-4b65-8e96-e3837404b7e4"
RETAINED = hosted.RETAINED_DEPLOYMENTS | {PREVIOUS}
PREVIOUS_ENTRIES = (hosted.PREDECESSOR_ENTRIES.keys() - {"index.html", "assets/hosted-app-DRgTRrzX.js", "assets/index-D20RsHRd.js"})
PREVIOUS_ENTRIES = {name: hosted.PREDECESSOR_ENTRIES[name] for name in PREVIOUS_ENTRIES} | {
    "index.html": "8509475b37fa14aaf701ec13f0d6549eae9108fdfab3ed431cdc5e210d0fc8da",
    "assets/hosted-app-B2qDlrzI.js": "33b309f8187f74b4060886636bc2385ba481122732d0b51693a97b9d1bee1676",
    "assets/index-V5kecVyE.js": "fd70790f4920b3ccdb1d49e95f68283526489031c22f93f56f1326b49891040d",
}
AUTH_PATHS = ("/auth/health", "/auth/start", "/auth/callback", "/auth/state", "/auth/refresh", "/auth/logout")
WORKER_FILES = ("/_worker.js", "/_routes.json")


class Target(hosted.Target):
    retained_deployments = RETAINED

    def __init__(self, account, token, auth, candidate):
        super().__init__(account, token, auth)
        self.update_candidate = candidate


def previous(service, deployments, *, canonical):
    prior = [item for item in deployments if item["id"] == PREVIOUS]
    require(len(prior) == 1 and common.manifest_digest(PREVIOUS_ENTRIES) == hosted.UPDATE_MANIFEST,
            "Manifest deployment rollback PR #104 tidak cocok.")
    info = daily.deployment_info(prior[0])
    require((info.get("branch"), info.get("commit_hash"), info.get("commit_message")) ==
            (hosted.BRANCH, hosted.UPDATE_CANDIDATE, "GT2 Hosted Connected 48529773862"),
            "Metadata deployment rollback PR #104 tidak cocok.")
    immutable = hosted.deployment_host(prior[0])
    hosted.verify_content(service, (hosted.HOST, immutable) if canonical else (immutable,), PREVIOUS_ENTRIES)


def inventory(service, active, expected):
    deployments = service.deployments()
    require(len(deployments) == len(expected) and {item["id"] for item in deployments} == expected and
            (service.production() or {}).get("id") == active, "Inventaris deployment sesi berubah.")
    return deployments


def verify_auth_access(hosts):
    for host in hosts:
        for path in AUTH_PATHS + WORKER_FILES:
            hosted.verify_private(host, path)


def preflight(service, token, entries):
    previous(service, inventory(service, PREVIOUS, RETAINED), canonical=True)
    require(all(bindings(service.pages()).values()), "Binding Production sesi belum lengkap.")
    window = qc.input_id("GT2_HOSTED_ACCESS_WINDOW") if os.environ.get("GT2_HOSTED_ACCESS_WINDOW") else None
    require(min(service.pages_expiry(), service.access_expiry(token, window)) >= daily.now() + daily.WINDOW,
            "Jendela kredensial tidak cukup.")
    hosted.check_legacy(service)
    wildcard = f"{hosted.secrets.token_hex(4)}.{hosted.HOST}"
    verify_auth_access((hosted.HOST, wildcard))
    for host in (hosted.HOST, wildcard):
        for path in qc.access_paths(entries):
            hosted.verify_private(host, path)
    hosted.verify_empty_origin(wildcard, service.auth)
    print("Preflight sesi lulus. Access, deployment rollback dan binding Production terverifikasi.", flush=True)


def postflight(service, deployment, entries):
    hosts = (hosted.HOST, hosted.deployment_host(deployment))
    hosted.verify_content(service, hosts, entries, headers_path=artifact.HEADERS_PATH)
    verify_auth_access(hosts)
    for host in hosts:
        for path in WORKER_FILES:
            status, _, body = common.request(f"https://{host}{path}", service.auth)
            require(status == 404 and common.hash_bytes(body) == entries["404.html"],
                    f"Berkas internal Worker dapat diakses pada {host}{path}.")
    status, headers, body = common.request(f"{hosted.ORIGIN}/auth/health", service.auth)
    require(status == 200 and headers.get("Cache-Control") == "no-store, private" and body == b'{"ready":true}',
            "Worker belum membuktikan JWT Service Auth, kunci sesi dan skema D1.")
    status, headers, body = common.request(f"{hosted.ORIGIN}/auth/state", service.auth)
    require(status == 401 and headers.get("Cache-Control") == "no-store, private" and b'"error"' in body,
            "Worker tidak menolak Service Auth pada jalur sesi pengguna.")
    previous(service, inventory(service, deployment["id"], RETAINED | {deployment["id"]}), canonical=False)
    hosted.check_legacy(service)
    require((service.production() or {}).get("id") == deployment["id"], "Deployment aktif berubah selama postflight.")
    print(f"Postflight sesi lulus. Deployment {deployment['id']} dengan rollback {PREVIOUS}.", flush=True)


def main(mode, directory, expected):
    entries = artifact.manifest(directory)
    digest = common.manifest_digest(entries)
    require(mode in ("session-preflight", "session-update") and digest == expected,
            "Mode atau manifest kandidat sesi tidak sah.")
    gate = common.dispatch_commit()
    commit = os.environ.get("GT2_HOSTED_CANDIDATE")
    token = os.environ.get("GITHUB_TOKEN")
    require(token and commit == gate and qc.input_id("GT2_HOSTED_REVIEW_PR") == REVIEW_PR,
            "Gate sesi hanya menerima merge PR #108 pada main.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate, "Main berubah.")
    reviewed = hosted.verify_review(token, commit, digest, REVIEW_PR, qc.input_id("GT2_HOSTED_REVIEW"))
    require(reviewed <= daily.now() and daily.now() + daily.WINDOW <= reviewed + timedelta(hours=24),
            "Jendela review sesi tidak cukup.")
    daily.cost_sources(token, {"freePlanEvidence": hosted.COST_EVIDENCE, "githubBudgetEvidence": hosted.COST_EVIDENCE})
    if mode == "session-update":
        note = daily.owner_comment(token, qc.input_id("GT2_HOSTED_AUTHORIZATION"))
        record = daily.record(note, "GT2 Hosted Connected session update authorization")
        require(record == {"project": hosted.PROJECT, "branch": hosted.BRANCH, "origin": hosted.ORIGIN,
                           "candidate": commit, "manifestSha256": digest, "previousDeployment": PREVIOUS,
                           "previousManifestSha256": hosted.UPDATE_MANIFEST, "candidatePosts": 1,
                           "googleSmokeRuns": 0, "scope": "drive.file", "data": "fictional", "d1Plan": "Free",
                           "additionalCostIdr": 0} and
                all(type(record[key]) is int for key in ("candidatePosts", "googleSmokeRuns", "additionalCostIdr")) and
                reviewed <= daily.timestamp(note["created_at"]) <= daily.now(), "Otorisasi sesi tidak cocok.")
        run = os.environ.get("GITHUB_RUN_ID")
        require(common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
                "Update sesi memerlukan dispatch baru.")
        daily.once(token, commit, run, workflow=hosted.WORKFLOW, job=JOB, all_commits=True)
    service = Target(*common.pages_credentials(), common.access_credentials(), commit)
    preflight(service, token, entries)
    if mode == "session-update":
        require(daily.now() + daily.WINDOW <= reviewed + timedelta(hours=24) and
                common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate, "Main atau jendela review berubah.")
        inventory(service, PREVIOUS, RETAINED)
        deployment = service.upload(directory, RETAINED, commit, f"GT2 Hosted Connected Session {run}", no_bundle=True)
        postflight(service, deployment, entries)


if __name__ == "__main__":
    try:
        mode, path, digest = sys.argv[1:]
        main(mode, Path(path), digest)
    except (OSError, common.GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Input atau hasil verifikasi sesi tidak sah.", file=sys.stderr)
        sys.exit(1)
