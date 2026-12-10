"""Restore the pre-existing, verified PR #104 artifact without uploading or deleting files."""

import os
import sys
import time

import hosted_session_observe as observation
import hosted_session_release as release
from hosted_connected_release import common, daily, qc, require

ACTIVE = "10141345-7cce-4078-851e-2d26c8679aa5"
EXPECTED = release.RETAINED | {ACTIVE}
JOB = "Restore Hosted Connected PR 104"


def validate_authorization(token):
    evidence = daily.owner_comment(token, qc.input_id("GT2_HOSTED_AUTHORIZATION"))
    record = daily.record(evidence, "GT2 Hosted Connected session rollback authorization")
    require(record == {"project": release.hosted.PROJECT, "activeDeployment": ACTIVE,
                       "rollbackDeployment": release.PREVIOUS, "rollbackManifestSha256": release.hosted.UPDATE_MANIFEST,
                       "rollbackPosts": 1, "additionalCostIdr": 0} and
            all(type(record[key]) is int for key in ("rollbackPosts", "additionalCostIdr")) and
            daily.timestamp(evidence["created_at"]) <= daily.now(), "Otorisasi rollback tidak cocok.")


def restore(service):
    inventory = release.inventory(service, ACTIVE, EXPECTED)
    active = next(item for item in inventory if item["id"] == ACTIVE)
    metadata = daily.deployment_info(active)
    require((metadata.get("commit_hash"), metadata.get("commit_message")) ==
            (observation.CANDIDATE, f"GT2 Hosted Connected Session {observation.RUN}"), "Metadata kandidat aktif tidak cocok.")
    release.previous(service, inventory, canonical=False)
    release.verify_auth_access((release.hosted.HOST, release.hosted.deployment_host(active)))
    release.hosted.check_legacy(service)
    release.inventory(service, ACTIVE, EXPECTED)

    print("Rollback POST tunggal ke deployment PR #104.", flush=True)
    try:
        common.cloudflare(service.account, service.token, f"/deployments/{release.PREVIOUS}/rollback", "POST",
                          project=release.hosted.PROJECT)
    except (OSError, ValueError, KeyError, common.GateError) as error:
        reason = str(error) if isinstance(error, common.GateError) else "hasil POST belum pasti"
        print(f"Respons rollback: {reason}. Memeriksa status tanpa POST ulang.", flush=True)

    for attempt in range(7):
        current = (service.production() or {}).get("id")
        if current == release.PREVIOUS:
            break
        require(current == ACTIVE, "Deployment aktif berubah di luar target rollback.")
        if attempt < 6:
            time.sleep(4)
    else:
        raise common.GateError("PR #104 belum aktif. Rollback tidak diulang.")

    verify_restored(service)


def verify_restored(service):
    release.previous(service, release.inventory(service, release.PREVIOUS, EXPECTED), canonical=True)
    release.verify_auth_access((release.hosted.HOST,))
    status, _, body = common.request(release.hosted.ORIGIN + "/auth/state", service.auth)
    require(status == 404 and common.hash_bytes(body) == release.PREVIOUS_ENTRIES["404.html"],
            "Rute sesi kandidat masih aktif pada hostname kanonis.")
    release.hosted.check_legacy(service)
    release.inventory(service, release.PREVIOUS, EXPECTED)
    print(f"Rollback lulus. PR #104 aktif pada {release.PREVIOUS}. Kandidat dan deployment sebelumnya dipertahankan.", flush=True)


def main():
    gate = common.dispatch_commit()
    token = os.environ.get("GITHUB_TOKEN")
    run = os.environ.get("GITHUB_RUN_ID")
    require(token and common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1" and
            os.environ.get("GT2_HOSTED_CANDIDATE") == release.hosted.UPDATE_CANDIDATE and
            os.environ.get("GT2_HOSTED_MANIFEST") == release.hosted.UPDATE_MANIFEST,
            "Rollback memerlukan dispatch baru yang terikat ke PR #104.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate, "Main berubah.")
    validate_authorization(token)
    daily.once(token, gate, run, workflow=release.hosted.WORKFLOW, job=JOB, all_commits=True)
    cost_id = release.hosted.COST_EVIDENCE
    daily.cost_sources(token, {"freePlanEvidence": cost_id, "githubBudgetEvidence": cost_id})
    service = release.Target(*common.pages_credentials(), common.access_credentials(), observation.CANDIDATE)
    window = qc.input_id("GT2_HOSTED_ACCESS_WINDOW")
    require(min(service.pages_expiry(), service.access_expiry(token, window)) >= daily.now() + daily.WINDOW,
            "Jendela kredensial tidak cukup untuk rollback.")
    restore(service)


if __name__ == "__main__":
    try:
        main()
    except (OSError, common.GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Rollback memerlukan verifikasi baca-saja.", file=sys.stderr)
        sys.exit(1)
