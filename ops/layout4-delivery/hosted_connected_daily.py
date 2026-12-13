"""One reviewed static update, preserving the PR #124 rollback and existing candidates."""

from datetime import timedelta
import json
import os
from pathlib import Path
import sys
import time
from urllib.parse import urlsplit

import hosted_daily_history as history
import hosted_session_release as session
from hosted_session_rollback import EXPECTED as RETAINED
from hosted_connected_release import common, daily, qc, require

hosted = session.hosted
PREVIOUS = "d539c9eb-d786-4930-b09a-37cb986e234f"
PREVIOUS_COMMIT = "227793fbbb854874e87037c035a5bd256692d381"
PREVIOUS_MANIFEST = "122c19823b81ab1bc4bc5005c61614449eb859f3dbf58febf298c50346d924b6"
# The successful PR #126 postflight is recorded in Issue #41 comment 7644827247.
EARLY_ACCESS = "5eb652b7-6b49-4594-961b-96e2eb330d47"
EARLY_ACCESS_COMMIT = "1c5b01cc37edb09defa4dbb16a1b450cd455c9ae"
EARLY_ACCESS_RUN = "48933133678"
EARLY_ACCESS_MANIFEST = "d30c2721033da6287e4f13b7f1e32d908eeb2a6836987144c775edfbb89a99dd"
# PR #127 postflight succeeded on run 48939095320. PR #124 remains the rollback.
DIAGNOSTIC_RELEASE = "a45ac27e-4b32-449b-a79e-bc80644692b0"
DIAGNOSTIC_COMMIT = "be317e2016804f9ca27110397d5aecaff0f63b05"
DIAGNOSTIC_RUN = "48939095320"
DIAGNOSTIC_MANIFEST = "88d45c790a65c21395cb0798188d27d45eae30839fe0b7665dc574178759b64d"
# PR #128 postflight succeeded on run 48940249629 (Issue #41 comment 7646117832).
PRODUCT_REFINEMENT = "c29c8c23-27ed-42eb-bad7-c784c57edbc1"
PRODUCT_REFINEMENT_COMMIT = "8a7e5d99d116318782f78f305abbb5f86203030b"
PRODUCT_REFINEMENT_RUN = "48940249629"
PRODUCT_REFINEMENT_MANIFEST = "158024e5c78bc3331b090f02e30e80db58ddce8ef2a687cee1f96c8e7ae5f1fd"
# PR #129 postflight succeeded on run 48951584419 (Issue #41 comment 7648116998).
SPACING_PREDECESSOR = "2cdba9c4-216c-4ca0-8fb7-48c5e3292647"
SPACING_PREDECESSOR_COMMIT = "8e5f3b2a62d723a7a7809117da5fb2b62a9ddaa9"
SPACING_PREDECESSOR_RUN = "48951584419"
SPACING_PREDECESSOR_MANIFEST = "5ee9eef267b4aa991c1d2596975159df60876b61a90537a7a7ec40e253bdb0b3"
# Hosted PR #131 postflight, Issue #41 comment 7650766668.
PERFORMANCE_PREDECESSOR = "11e6f95b-53f2-4abc-bb88-f83ea3c6158d"
PERFORMANCE_PREDECESSOR_COMMIT = "afc713885e8aaa3990f238dabbfb0125274be3b7"
PERFORMANCE_PREDECESSOR_RUN = "48968729131"
PERFORMANCE_PREDECESSOR_MANIFEST = "aa210a577fc03bb53885f5851dfcdc51d43762ed5bf2e71611ec95dcccc38351"
# PR #132 postflight, Issue #41 comment 7651626962.
RECONNECT_PREDECESSOR = "e1cd94b4-7b05-4687-9591-6a6dfa92b8a1"
RECONNECT_PREDECESSOR_COMMIT = "aee7f218184a65d1a068d9c2f2eea448d2dc70d2"
RECONNECT_PREDECESSOR_RUN = "48974359762"
RECONNECT_PREDECESSOR_MANIFEST = "ab1f7c5caa7ce1b21751fc6366d7d460e968ed29fd0bd0bdc56eedafeab8fef3"
# PR #135 postflight passed on run 49005210542. The verified artifact is from run 49003353145.
ACTIVE = "1f6c5c7d-db30-4164-9a2c-8961d60b9c7c"
ACTIVE_COMMIT = "37ae8ce508f40e4e7df771df984e8e646fcab329"
ACTIVE_RUN = "49005210542"
ACTIVE_MANIFEST = "1dc106dfbc8b86721c01022b585d228d92a5afd50f11905103f35446a417185a"
EXPECTED = RETAINED | {
    "3ecb0676-8e19-4e92-a11d-bf0152e0e697", "2625c927-a4c1-447f-bda4-2d7bc003524b",
    "4dc3d3cf-d49e-4868-be63-5111f45b8108", "9217693d-b130-4170-91a9-5d3219a3b0d0",
    "1799a083-743e-45ea-a17a-ec13860be820", PREVIOUS, EARLY_ACCESS, DIAGNOSTIC_RELEASE, PRODUCT_REFINEMENT, SPACING_PREDECESSOR, PERFORMANCE_PREDECESSOR, RECONNECT_PREDECESSOR, ACTIVE,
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


EARLY_ACCESS_ENTRIES = {
    path: digest for path, digest in PREVIOUS_ENTRIES.items()
    if path not in ("index.html", "assets/hosted-app-uupEQEiO.js", "assets/index-zun3NceP.js")
} | {
    "assets/hosted-app-DYYBWzKa.js": "46fc1d69d239e9c1c79c14b6f9bdfac3f503713c0086b065c80ef63248a99efe",
    "assets/index-D9iZyVXK.js": "d2a3abe2f6e2ef1dc671fec267bc2f128f0504efc7dc2bd5c0702624be5fb9f5",
    "index.html": "e84ecfd0f13c902c5331151fd529dd541838d9b02adda156efe631d3fe4c9be6",
}


DIAGNOSTIC_ENTRIES = {
    path: digest for path, digest in PREVIOUS_ENTRIES.items()
    if path not in ("index.html", "assets/hosted-app-uupEQEiO.js", "assets/index-zun3NceP.js")
} | {
    "assets/hosted-app-DobEv392.js": "f759fed1553b4e79d336bb44c1efa88280db1f8985aa5adafc0f61d535dcb661",
    "assets/index-DUxzLb91.js": "312324ec69717ad62a04493189192f346dfe3f35d852e8a19831536e7f1eec3d",
    "index.html": "5872685326889380ed52f82776ba0810c0ef3300cc1e36dd102c043c4e8c0f38",
}


PRODUCT_REFINEMENT_ENTRIES = {
    "404.html": PREVIOUS_ENTRIES["404.html"],
    "_headers": PREVIOUS_ENTRIES["_headers"],
    "licenses/THIRD-PARTY.txt": PREVIOUS_ENTRIES["licenses/THIRD-PARTY.txt"],
    "assets/hosted-app-D0qUsxV7.css": "a6d4eac13eb8d298730d7b459b3ea780284bc4afb774c951c96d0ecc061e6cf3",
    "assets/hosted-app-pgEdKYjE.js": "17db2747fd36271f38763ca765d9996f03130f9d5417890aba2d95985b8d1a57",
    "assets/index-B4EUYPRu.js": "a7a46e106acb1d347b850b6b6b02110d88ac7c18ae6d49f8ce67b2d2b56f0ea0",
    "assets/index-DLTGhNvJ.css": "d29cd674819d7b4797ccc54548b5cb1925e5686b877b2b3222c59c2a67f37b5f",
    "index.html": "742e1e47adfe9aa99e4422640bac17ed6def812ad120b540aa5911b28a60dc2d",
}


SPACING_PREDECESSOR_ENTRIES = {
    "404.html": PREVIOUS_ENTRIES["404.html"],
    "_headers": PREVIOUS_ENTRIES["_headers"],
    "licenses/THIRD-PARTY.txt": PREVIOUS_ENTRIES["licenses/THIRD-PARTY.txt"],
    "assets/hosted-app-C-R4uR2T.css": "557c734c5b4a552e9ee7f6ff1c6fed93b1cc3d7a87ab9d3232a9def4c2f02519",
    "assets/hosted-app-C1pfE95K.js": "9194689db041eddecef54684e3c72ee34dfce3a15ee6e1a4e4f52a27bbce5240",
    "assets/index-CkEG_hMX.js": "a0c9f2fde4cbd6c00f875e7761ddcc34abe909a2e627296388c0b4b162f3bf89",
    "assets/index-DLTGhNvJ.css": "d29cd674819d7b4797ccc54548b5cb1925e5686b877b2b3222c59c2a67f37b5f",
    "index.html": "8c3e6362184df1ff3ddbfaac06694fe63c2aea0b65c1bdd286a7e8a9820cb631",
}


PERFORMANCE_PREDECESSOR_ENTRIES = {
    "404.html": "7a83e6894605769aa09f52ca9eeb9f4d306106865166a36bda56cb400cf711cf",
    "_headers": "000a18a148b04a3d907bf3b007c2d0de44164c67b79887e8812553afd9c75d55",
    "assets/hosted-app-DN6PdJy1.css": "3a715f70eb426afc9272f1eb40b7a71d173c5de9346fe39ae92e3983652c250f",
    "assets/hosted-app-id2lPCXN.js": "9e43dc4494d291ee55be623d186ea5531edef92237b31fe14023d84afbaa741f",
    "assets/index-CTKaom-C.css": "704b578e75802db1f789f8d0d54a303da7c5fcfc693b8dda5fa9d1c6dfa36eb6",
    "assets/index-NdrIqt5e.js": "e78f8bc196b6ac2ad6932af8baad1e508cd31c81b12df43b2d3dc77cf0cc807d",
    "index.html": "693a9dec10ffdc43a89d78e4ccf061c49b5c1aa7aafc59bd8bf0900a721b231d",
    "licenses/THIRD-PARTY.txt": "f68fb41c743192a94777fffe19577fb88d0e42454f26d10808303a770e72f272",
}


RECONNECT_PREDECESSOR_ENTRIES = {
    "404.html": "7a83e6894605769aa09f52ca9eeb9f4d306106865166a36bda56cb400cf711cf",
    "_headers": "000a18a148b04a3d907bf3b007c2d0de44164c67b79887e8812553afd9c75d55",
    "assets/hosted-app-DN6PdJy1.css": "3a715f70eb426afc9272f1eb40b7a71d173c5de9346fe39ae92e3983652c250f",
    "assets/hosted-app-K08Fh1wm.js": "55cdb660b55a7a2f3429a111014f97ba488d2623de53b6d772a7068c6cdbc32d",
    "assets/index-CpCEwTz-.css": "253e8369dded609a241e313255c35a5e985c1bb94e00895e704b9e9abeb69c54",
    "assets/index-D3H4IX5I.js": "c490bd70b3dc4f42ca8ab9cf003b42d169c04257f16246131a1efd1c5212a501",
    "index.html": "1e727000e46aa0ad5e4382d5810314c1233cae854e24c883bee583b8b6b5ee37",
    "licenses/THIRD-PARTY.txt": "e9babe52474754ed11d993f23759d87ef2936d5ddf0df08f64098276aae09011",
}


ACTIVE_ENTRIES = {
    "_headers": "000a18a148b04a3d907bf3b007c2d0de44164c67b79887e8812553afd9c75d55",
    "404.html": "7a83e6894605769aa09f52ca9eeb9f4d306106865166a36bda56cb400cf711cf",
    "assets/hosted-app-C3qFZRlK.js": "96c14a4429d219961ecd4ff5e7e1df69cf473631553f65ddc4b69c2248d841db",
    "assets/hosted-app-DN6PdJy1.css": "3a715f70eb426afc9272f1eb40b7a71d173c5de9346fe39ae92e3983652c250f",
    "assets/index-CpCEwTz-.css": "253e8369dded609a241e313255c35a5e985c1bb94e00895e704b9e9abeb69c54",
    "assets/index-CZL0-TA9.js": "40488f2e50f568fff1200a48da49f3d6385d3f0684430d0bbcf8f057b6ef31cc",
    "index.html": "546e26d0f0dc391c76ef4342c10b4118170c27a2361ac0d6e63d4005c9a5ca9e",
    "licenses/THIRD-PARTY.txt": "e9babe52474754ed11d993f23759d87ef2936d5ddf0df08f64098276aae09011",
}


def verify_retained(service, deployments, identifier, commit, run, manifest, entries, *, canonical=False):
    require(common.manifest_digest(entries) == manifest, "Manifest deployment acuan berbeda.")
    prior = [item for item in deployments if item["id"] == identifier]
    require(len(prior) == 1, "Deployment acuan tidak tersedia.")
    info = daily.deployment_info(prior[0])
    require((info.get("branch"), info.get("commit_hash"), info.get("commit_message")) ==
            (hosted.BRANCH, commit, f"GT2 Hosted Connected v1.0 {run}"),
            "Metadata deployment acuan berbeda.")
    immutable = hosted.deployment_host(prior[0])
    hosted.verify_content(service, (hosted.HOST, immutable) if canonical else (immutable,), entries)


def verify_predecessors(service, deployments, *, canonical):
    verify_retained(service, deployments, ACTIVE, ACTIVE_COMMIT, ACTIVE_RUN, ACTIVE_MANIFEST, ACTIVE_ENTRIES,
                    canonical=canonical)
    verify_retained(service, deployments, RECONNECT_PREDECESSOR, RECONNECT_PREDECESSOR_COMMIT,
                    RECONNECT_PREDECESSOR_RUN, RECONNECT_PREDECESSOR_MANIFEST, RECONNECT_PREDECESSOR_ENTRIES)
    verify_retained(service, deployments, PERFORMANCE_PREDECESSOR, PERFORMANCE_PREDECESSOR_COMMIT,
                    PERFORMANCE_PREDECESSOR_RUN, PERFORMANCE_PREDECESSOR_MANIFEST, PERFORMANCE_PREDECESSOR_ENTRIES)
    verify_retained(service, deployments, SPACING_PREDECESSOR, SPACING_PREDECESSOR_COMMIT, SPACING_PREDECESSOR_RUN,
                    SPACING_PREDECESSOR_MANIFEST, SPACING_PREDECESSOR_ENTRIES)
    verify_retained(service, deployments, PRODUCT_REFINEMENT, PRODUCT_REFINEMENT_COMMIT, PRODUCT_REFINEMENT_RUN,
                    PRODUCT_REFINEMENT_MANIFEST, PRODUCT_REFINEMENT_ENTRIES)
    verify_retained(service, deployments, DIAGNOSTIC_RELEASE, DIAGNOSTIC_COMMIT, DIAGNOSTIC_RUN,
                    DIAGNOSTIC_MANIFEST, DIAGNOSTIC_ENTRIES)
    verify_retained(service, deployments, EARLY_ACCESS, EARLY_ACCESS_COMMIT, EARLY_ACCESS_RUN,
                    EARLY_ACCESS_MANIFEST, EARLY_ACCESS_ENTRIES)
    verify_retained(service, deployments, PREVIOUS, PREVIOUS_COMMIT, "48724847200", PREVIOUS_MANIFEST, PREVIOUS_ENTRIES)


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
    verify_predecessors(service, session.inventory(service, ACTIVE, EXPECTED), canonical=True)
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
    verify_predecessors(service, session.inventory(service, deployment["id"], EXPECTED | {deployment["id"]}), canonical=False)
    hosted.check_legacy(service)
    session.inventory(service, deployment["id"], EXPECTED | {deployment["id"]})
    print(f"Postflight statis lulus. Deployment {deployment['id']}. Rollback PR #124 tersedia.", flush=True)


def verify_lineage(token, candidate, gate):
    require(common.matches(common.SHA, candidate) and
            common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate,
            "Main atau SHA kandidat statis berbeda dari dispatch.")
    if candidate == gate:
        return
    comparison = common.github(token, f"/compare/{candidate}...{gate}")
    files = comparison["files"]
    require(comparison["status"] == "ahead" and comparison["merge_base_commit"]["sha"] == candidate and
            0 < len(files) < 300, "Riwayat perubahan gate setelah kandidat belum terverifikasi.")
    for file in files:
        for path in (file["filename"], file.get("previous_filename", file["filename"])):
            require(path.startswith("ops/layout4-delivery/") or
                    path in (".github/workflows/gt2-hosted-connected.yml", "docs/GT2_HOSTED_CONNECTED_ALPHA.md"),
                    "Main memuat perubahan aplikasi setelah kandidat yang direview.")


def verify_artifact_source(token, candidate, run_id):
    require(common.matches(common.SHA, candidate) and common.matches(r"[1-9][0-9]*", run_id),
            "SHA kandidat atau nomor run artefak tidak sah.")
    run = common.github(token, f"/actions/runs/{run_id}")
    require(run.get("head_sha") == candidate and run.get("head_branch") == "main" and
            run.get("event") == "workflow_dispatch" and run.get("path") == ".github/workflows/" + hosted.WORKFLOW and
            run.get("status") == "completed" and run.get("run_attempt") == 1,
            "Sumber artefak bukan run kandidat yang terverifikasi.")
    response = common.github(token, f"/actions/runs/{run_id}/attempts/1/jobs?per_page=100")
    jobs = response["jobs"]
    verify = [job for job in jobs if job.get("name") == "verify"]
    require(response["total_count"] == len(jobs) < 100 and len(verify) == 1 and verify[0].get("conclusion") == "success",
            "Build artefak kandidat belum berhasil diverifikasi.")


def main(mode, directory, expected):
    entries = hosted.manifest(directory)
    digest = common.manifest_digest(entries)
    require(mode in ("daily-preflight", "daily-update", "daily-upload", "daily-postflight") and digest == expected,
            "Mode atau manifest statis tidak sah.")
    gate = common.dispatch_commit()
    candidate = os.environ.get("GT2_HOSTED_CANDIDATE")
    token = os.environ.get("GITHUB_TOKEN")
    require(token, "Token pemeriksaan GitHub diperlukan.")
    verify_lineage(token, candidate, gate)
    reviewed = hosted.verify_review(token, candidate, digest, qc.input_id("GT2_HOSTED_REVIEW_PR"), qc.input_id("GT2_HOSTED_REVIEW"))
    deadline = reviewed + timedelta(hours=24)
    require(reviewed <= daily.now() and daily.now() + daily.WINDOW <= deadline, "Jendela review tidak cukup.")
    daily.cost_sources(token, {"freePlanEvidence": hosted.COST_EVIDENCE, "githubBudgetEvidence": hosted.COST_EVIDENCE})
    run = os.environ.get("GITHUB_RUN_ID")
    if mode != "daily-preflight":
        note = daily.owner_comment(token, qc.input_id("GT2_HOSTED_AUTHORIZATION"))
        record = daily.record(note, "GT2 Hosted Connected daily readiness authorization")
        require(record == {"project": hosted.PROJECT, "branch": hosted.BRANCH, "origin": hosted.ORIGIN,
                           "candidate": candidate, "manifestSha256": digest, "previousDeployment": ACTIVE,
                           "previousManifestSha256": ACTIVE_MANIFEST, "candidatePosts": 1, "googleSmokeRuns": 0,
                           "scope": "drive.file", "data": "fictional", "additionalCostIdr": 0} and
                all(type(record[key]) is int for key in ("candidatePosts", "googleSmokeRuns", "additionalCostIdr")) and
                reviewed <= daily.timestamp(note["created_at"]) <= daily.now(), "Otorisasi update statis tidak cocok.")
        require(common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
                "Update statis memerlukan dispatch baru.")
        if mode != "daily-postflight":
            history.once(token, candidate, gate, run)
    service = session.Target(*common.pages_credentials(), common.access_credentials(), candidate)
    service.retained_deployments = EXPECTED
    message = f"GT2 Hosted Connected v1.0 {run}"
    if mode == "daily-postflight":
        identifier = os.environ.get("GT2_HOSTED_DEPLOYMENT")
        require(common.matches(common.ID, identifier), "ID deployment dari langkah upload tidak sah.")
        deployments = session.inventory(service, identifier, EXPECTED | {identifier})
        deployment = next(item for item in deployments if item["id"] == identifier)
        info = daily.deployment_info(deployment)
        require((info.get("branch"), info.get("commit_hash"), info.get("commit_message")) ==
                (hosted.BRANCH, candidate, message), "Metadata deployment untuk postflight berbeda.")
        postflight(service, deployment, entries)
        return
    if mode == "daily-upload":
        require(os.environ.get("GT2_HOSTED_PREFLIGHT_OK") == "true",
                "Langkah preflight untuk percobaan ini belum lulus.")
        output = os.environ.get("GITHUB_OUTPUT")
        require(output and daily.now() + daily.WINDOW <= deadline and
                common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate,
                "Main atau jendela review berubah sebelum upload.")
        session.inventory(service, ACTIVE, EXPECTED)
        deployment = service.upload(directory, EXPECTED, candidate, message)
        identifier = deployment.get("id")
        require(common.matches(common.ID, identifier), "Cloudflare belum mengonfirmasi ID deployment.")
        with Path(output).open("a", encoding="utf-8") as handle:
            print(f"deployment={identifier}", file=handle)
        return
    preflight(service, token, entries)
    if mode == "daily-preflight":
        try:
            inspect_access_audience(service)
        except (OSError, ValueError, KeyError, TypeError, common.GateError):
            print("Perbandingan AUD Access belum tersedia.", flush=True)


if __name__ == "__main__":
    try:
        mode, path, digest = sys.argv[1:]
        if mode == "verify-artifact-source":
            verify_artifact_source(os.environ.get("GITHUB_TOKEN"), path, digest)
        else:
            main(mode, Path(path), digest)
    except (OSError, common.GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, common.GateError) else "Hasil verifikasi Hosted statis tidak sah.", file=sys.stderr)
        sys.exit(1)
