"""Read-only diagnostics for the isolated Product QC target.

This module deliberately has no publish, rollback, provisioning or mutation entry point.
A green diagnostic is not authorization or evidence that a new deployment exists.
"""

import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

import daily_release as daily
import release as common
from release import GateError, require

CANDIDATE = "830b410677a1ee2d3c48ea70adc4eb7f0f999a42"
REVIEWED_HEAD = "5e7bff5e14aa8402989dc6fb1c508ac51946e6fc"
REVIEWED_BASE = "b8a98d9bd2dd222881061fa7ab871475be921b89"
MANIFEST = "1f17ef7ee50100b95e8ea4c226c2d4f0ff50bf9790cae82c4dcba66bab41d252"
FILES = {
    "404.html": "6d5be241450deb51d867ea83b7e2858381e01c259e0e9e7287a7cbb30eac5fbb",
    "_headers": "e9c16fb873a58126cba67f3ebeda4b6a445467aae16dce37a5d2728bde1552df",
    "assets/index-ClIY4y9T.js": "ba2ee4dda8d369052de9ff7ef49b05be12d419449c2b242b0cf37fd36cf68e0a",
    "assets/index-tIxi4c_b.css": "d1d1dcaf147abfeb309fbd6fbb0d6cb0380c326f9562182e7577962140fa6f69",
    "index.html": "02c40da309aeb16c8700a3f94653ad90554d366ac004b4db76926884e398a137",
    "licenses/THIRD-PARTY.txt": "f68fb41c743192a94777fffe19577fb88d0e42454f26d10808303a770e72f272",
}
BRANCH = "product-qc-private"
ALIAS = f"{BRANCH}.{common.HOST}"
DAILY_ID = "ea87a9a1-0566-4290-b353-bc64841bad4c"
DAILY_MANIFEST = "2a7db9f7935564da2eb91be53b746af862cb8ed2184dc9b2c39d0c2f755fb919"
ROUTES = ("/", "/index.html", "/_headers", "/rute-verifikasi-gt2-tidak-ada",
          *("/" + name for name in FILES if name.startswith(("assets/", "licenses/"))))


def candidate_identity(token):
    require(common.manifest_digest(FILES) == MANIFEST, "Hash daftar file QC berbeda dari review.")
    pr = common.github(token, "/pulls/77")
    commit = common.github(token, f"/git/commits/{CANDIDATE}")
    require(pr.get("merged") is True and pr.get("merge_commit_sha") == CANDIDATE
            and pr["head"]["sha"] == REVIEWED_HEAD and pr["base"]["ref"] == "main"
            and pr["head"]["repo"]["full_name"] == common.REPO
            and [item["sha"] for item in commit["parents"]] == [REVIEWED_BASE, REVIEWED_HEAD]
            and commit["message"].startswith("[CF-Pages-Skip]"),
            "Identitas kandidat PR 77 berubah atau tidak sesuai review.")


def empty_target(project, previews):
    require(common.stable_deployment(project) == daily.STABLE and project["production_branch"] != BRANCH,
            "Target QC bukan preview terisolasi dari produksi yang diharapkan.")
    require(not any(daily.owns(item, ALIAS) or daily.deployment_info(item).get("branch") == BRANCH
                    for item in previews), "Target QC sudah digunakan. Jangan menimpa atau mengulang upload.")


def anonymous_route(path):
    require(path in ROUTES, "Rute QC di luar allowlist.")
    status, headers, _ = common.request(f"https://{ALIAS}{path}", method="GET")
    location = urlsplit(headers.get("Location", ""))
    require(status in (302, 303) and location.scheme == "https" and location.netloc == common.ACCESS_TEAM
            and location.path.startswith("/cdn-cgi/access/login/"),
            f"Access belum terverifikasi untuk calon target {path} (HTTP {status}).")


def check_daily(previews, auth):
    holders = [item for item in previews if daily.owns(item, daily.ALIAS)]
    require(len(holders) == 1 and holders[0]["id"] == DAILY_ID
            and holders[0].get("environment") == "preview"
            and daily.deployment_info(holders[0]).get("branch") == daily.BRANCH
            and (holders[0].get("latest_stage") or {}).get("status") == "success",
            "Hosted Daily tidak cocok dengan deployment referensi.")
    for host in (daily.ALIAS, daily.deployment_host(holders[0])):
        data = daily.verified_asset(host, "/", auth, verify_headers=True)
        refs = set(re.findall(rb'''(?:src|href)=["']/(''' + common.ASSET.encode() + rb''')["']''', data))
        paths = {value.decode("ascii") for value in refs}
        require(sorted(Path(name).suffix for name in paths) == [".css", ".js"], "Aset Daily tidak cocok.")
        entries = {name: common.hash_bytes(daily.verified_asset(host, "/" + name, auth, verify_headers=True))
                   for name in paths | {daily.LICENSE}}
        entries.update({"index.html": common.hash_bytes(data), "404.html": common.hash_bytes(
            daily.verified_asset(host, "/rute-verifikasi-gt2-tidak-ada", auth, 404, verify_headers=True)),
            "_headers": FILES["_headers"]})
        require(common.manifest_digest(entries) == DAILY_MANIFEST, "Manifest Hosted Daily referensi berubah.")
        daily.private_internal_routes(host, auth, entries["404.html"])


def diagnose():
    workflow_sha = common.dispatch_commit()
    token = os.environ.get("GITHUB_TOKEN")
    require(token, "GitHub token baca-saja diperlukan.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == workflow_sha,
            "Main berubah setelah dispatch.")
    candidate_identity(token)
    print("PASS: identitas kandidat PR 77 dan manifest terikat.")
    daily.cost_sources(token, {"freePlanEvidence": daily.FREE_PLAN, "githubBudgetEvidence": daily.GITHUB_BUDGET})
    print("PASS: bukti biaya owner terdahulu masih dalam jendela tujuh hari. Kapasitas Direct Upload tidak diketahui.")
    account, api_token = common.pages_credentials()
    auth = common.access_credentials()
    service = daily.Target(account, api_token, auth)
    require(service.pages_expiry() >= daily.now() + daily.WINDOW, "Token Pages tidak memiliki jendela valid yang cukup.")
    print("PASS: API Token Pages aktif dan jendela kedaluwarsa cukup.")
    project = service.pages()
    previews = service.previews()
    empty_target(project, previews)
    service.stable(daily.STABLE_ASSET)
    service.reference(previews)
    daily.old_preview(auth)
    check_daily(previews, auth)
    print("PASS: target terpisah; produksi, preview lama, dan Hosted Daily referensi dapat dibaca dengan Service Auth.")
    raw = os.environ.get("GT2_PRODUCT_QC_ACCESS_WINDOW", "")
    require(not raw or common.matches(r"[1-9][0-9]*", raw), "ID bukti jendela Access tidak sah.")
    try:
        expires = service.access_expiry(token, int(raw) if raw else None)
        require(expires >= daily.now() + daily.WINDOW, "Jendela Service Auth tidak cukup.")
    except GateError:
        print("Fingerprint SHA-256 Client ID setelah Service Auth terverifikasi: " +
              common.hash_bytes(auth["CF-Access-Client-Id"].encode("utf-8")))
        raise
    print("PASS: Service Auth dan jendela kredensial terverifikasi.")
    for path in ROUTES:
        anonymous_route(path)
    print("PASS: route calon alias menolak permintaan anonim.")
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == workflow_sha,
            "Main berubah selama pemeriksaan.")
    print("DIAGNOSTIC ONLY: verifikasi konfigurasi wildcard Access yang masih berlaku, biaya provider,"
          " otorisasi target, gate publikasi dan penarikan pada PR terpisah tetap diperlukan."
          " Host immutable baru belum ada. Tidak ada upload.")


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 1, "Hanya mode diagnostik baca-saja tersedia.")
        diagnose()
    except GateError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError, KeyError, TypeError):
        # Do not emit raw provider response, URLs with account IDs, or credential material.
        print("Pemeriksaan provider tidak pasti. Jangan melakukan upload.", file=sys.stderr)
        sys.exit(1)
