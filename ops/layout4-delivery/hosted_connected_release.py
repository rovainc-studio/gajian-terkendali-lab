"""Artifacts and gates for private Hosted Connected deployments."""

from datetime import timedelta
import os
from pathlib import Path
import secrets
import sys
import time
from urllib.parse import urlsplit

import daily_release as daily
import product_qc_release as qc
import release as common
from release import GateError, require

PROJECT = "gt2-connected-alpha"
BRANCH = "main"
HOST = f"{PROJECT}.pages.dev"
ORIGIN = f"https://{HOST}"
PRODUCT_QC_ID = "70ed9d37-b851-43c2-a37a-e3f77eaa77a8"
WORKFLOW = "gt2-hosted-connected.yml"
JOB = "Publish Hosted Connected Alpha"
COST_EVIDENCE = 7581725234
UPDATE_JOB = "Update Hosted Connected Alpha PR 104"
UPDATE_CANDIDATE = "70c6b13e0ba342ed5f4e0d54e08bfe82341885ae"
UPDATE_MANIFEST = "3cb6bb811f44bbdba710be50abd0a82a21c4f7752bad4e087e3cb4f8032814a6"
PREDECESSOR = "bb75d1af-6eea-4cce-874e-795ec7722756"
PREDECESSOR_COMMIT = "c2b2d28d854fce99343449ce21f2a688b4cb269c"
PREDECESSOR_RUN = "48527084701"
PREDECESSOR_MANIFEST = "a445096e17bfda342ff15256e35e67e46c6fd07ab517f6bb57d6fbf8fb33ddc4"
RETAINED_DEPLOYMENTS = frozenset({
    PREDECESSOR, "949edcad-ba61-4fff-9773-a6da4abb4596", "dc59129f-c739-48c3-bd37-a25890307bc5",
    "50db98ee-5291-422e-95ab-80c5802964a3", "8110d0d9-a7ec-4e1a-8af9-a5c9aa22429a",
})
PREDECESSOR_ENTRIES = {
    "404.html": "7a83e6894605769aa09f52ca9eeb9f4d306106865166a36bda56cb400cf711cf",
    "_headers": "000a18a148b04a3d907bf3b007c2d0de44164c67b79887e8812553afd9c75d55",
    "assets/hosted-app-BO93X1bU.css": "279b5ee3222d64b10add828d008a240a9c013348dd3867b216d5f68824ba61f9",
    "assets/hosted-app-DRgTRrzX.js": "9d5867884b1ed295f7fb56bb7fca90c6abaa5cbd704e9a9545fecdeedce7e88a",
    "assets/index-BLY2BCKO.css": "b2b0d25bae3867ebedbae933471bceeaeb77fa3ee3e57a12b3702ac689305969",
    "assets/index-D20RsHRd.js": "9580b1d1b36d66dacfb4e70703cb9cd4c5510f9c17203e37a55f03b3fe4f6c28",
    "index.html": "07da089e989af70f7194b0be696add26349aa5ca03f971edad3b5369b1ca6eb3",
    "licenses/THIRD-PARTY.txt": "f68fb41c743192a94777fffe19577fb88d0e42454f26d10808303a770e72f272",
}
# This exact job failed parsing the review note before any Cloudflare request or upload.
PREWRITE_REJECTIONS = {
    47452715559: ("37c96f0b6e4ff8bbe61d726d0aeeeb3347602eee", 145458476851),
}
HEADERS_PATH = common.ROOT / "../../alpha/_headers"
ASSET = r"assets/(?:index|hosted-app)-[A-Za-z0-9_-]+\.(?:css|js)"


def branded_icons(files):
    allowed = {"favicon.ico", "apple-touch-icon.png"}
    icons = files.keys() & allowed
    require(not icons or icons == allowed, "Berkas ikon GT2 belum lengkap.")
    return icons


def manifest(directory):
    require(directory.is_dir() and not directory.is_symlink(), "Direktori artefak tidak sah.")
    paths = list(directory.rglob("*"))
    require(all(not path.is_symlink() for path in paths), "Artefak memuat symlink.")
    require({path.relative_to(directory).as_posix() for path in paths if path.is_dir()} == {"assets", "licenses"},
            "Direktori Hosted Connected tidak cocok.")
    files = {path.relative_to(directory).as_posix(): path for path in paths if path.is_file()}
    fixed = {"_headers", "404.html", "index.html", daily.LICENSE}
    assets = files.keys() - fixed - branded_icons(files)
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


def authorize(token, commit, digest, *, update=False):
    owner = daily.owner_comment(token, qc.input_id("GT2_HOSTED_AUTHORIZATION"))
    heading = "GT2 Hosted Connected Alpha update authorization" if update else "GT2 Hosted Connected Alpha authorization"
    record = daily.record(owner, heading)
    pr_number = qc.input_id("GT2_HOSTED_REVIEW_PR")
    review_id = qc.input_id("GT2_HOSTED_REVIEW")
    expected = {"project": PROJECT, "branch": BRANCH, "origin": ORIGIN, "candidate": commit,
                "manifestSha256": digest, "candidatePosts": 1, "googleSmokeRuns": 0 if update else 1,
                "scope": "drive.file", "data": "fictional", "additionalCostIdr": 0}
    if update:
        require((pr_number, commit, digest) == (104, UPDATE_CANDIDATE, UPDATE_MANIFEST),
                "Jalur update hanya untuk kandidat PR #104.")
        expected.update(previousDeployment=PREDECESSOR, previousManifestSha256=PREDECESSOR_MANIFEST)
    require(record == expected and
            all(type(record[key]) is int for key in ("candidatePosts", "googleSmokeRuns", "additionalCostIdr")),
            "Otorisasi Hosted Connected tidak cocok dengan kandidat.")
    reviewed = verify_review(token, commit, digest, pr_number, review_id)
    require(reviewed <= daily.timestamp(owner["created_at"]) <= daily.now(),
            "Otorisasi harus tercatat setelah review.")
    return reviewed + timedelta(hours=24)


def verify_review(token, commit, digest, pr_number, review_id):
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
    return daily.timestamp(note["created_at"])


def immutable_host(host):
    label = host.removesuffix("." + HOST)
    return host == f"{label}.{HOST}" and common.matches(r"[0-9a-f]{8}", label)


def verify_private(host, path):
    require(host == HOST or immutable_host(host), "Host verifikasi di luar proyek Connected.")
    status, headers, _ = common.request(f"https://{host}{path}")
    target = urlsplit(headers.get("Location", ""))
    require(status in (302, 303) and target.scheme == "https" and target.netloc == common.ACCESS_TEAM and
            target.path == f"/cdn-cgi/access/login/{host}", f"Access tidak terverifikasi pada {host}{path}.")


class LegacyTarget(qc.Target):

    def reference(self, previews):
        super().reference(previews)
        qc_items = [item for item in previews if daily.owns(item, daily.PRODUCT_QC_ALIAS)]
        require(len(qc_items) == 1 and qc_items[0].get("id") == PRODUCT_QC_ID and
                daily.deployment_info(qc_items[0]).get("branch") == qc.BRANCH and
                (qc_items[0].get("latest_stage") or {}).get("status") == "success", "Acuan Product QC berubah.")


class Target(daily.Target):
    project = PROJECT
    branch = BRANCH
    retained_deployments = RETAINED_DEPLOYMENTS
    update_candidate = UPDATE_CANDIDATE

    def pages(self, path=""):
        return common.cloudflare(self.account, self.token, path, project=self.project)

    def production(self):
        project = self.pages()
        require(project.get("name") == PROJECT and project.get("subdomain") == HOST and
                project.get("source") is None and project.get("production_branch") == BRANCH and
                set(project.get("domains") or []) <= {HOST},
                "Proyek Connected bukan target Direct Upload terisolasi yang disetujui.")
        return project.get("canonical_deployment")

    def deployments(self):
        # Keep room for the candidate and one unexpected deployment.
        items = self.pages(f"/deployments?per_page={len(self.retained_deployments) + 2}")
        require(isinstance(items, list), "Daftar deployment Connected tidak sah.")
        return items

    def unused(self):
        require(self.production() is None and not self.deployments(),
                "Proyek Connected sudah memiliki deployment. Unggahan dihentikan.")

    def observe(self, baseline, commit, message):
        require(not baseline or baseline == self.retained_deployments and commit == self.update_candidate,
                "Acuan unggahan Connected di luar otorisasi.")
        for attempt in range(7):
            items = self.deployments()
            ids = {item["id"] for item in items}
            require(baseline <= ids and len(items) == len(ids) <= len(baseline) + 1,
                    "Daftar deployment Connected berubah di luar kandidat.")
            candidates = [item for item in items if item["id"] not in baseline]
            if candidates:
                item = candidates[0]
                require(item.get("environment") == "production" and
                        all(daily.deployment_info(item).get(key) == value for key, value in
                            (("branch", BRANCH), ("commit_hash", commit), ("commit_message", message))),
                        "Deployment Connected berbeda dari kandidat yang diotorisasi.")
                stage = item.get("latest_stage") or {}
                if stage.get("status") in ("failure", "canceled"):
                    raise GateError("Cloudflare melaporkan deployment Connected gagal.")
                if (stage.get("name"), stage.get("status")) == ("deploy", "success"):
                    active = self.production() or {}
                    if active.get("id") == item.get("id"):
                        return item
            if attempt < 6:
                time.sleep(4)
        raise GateError("Hasil upload Connected belum pasti. Periksa deployment sebelum mencoba lagi.")


def check_legacy(service):
    legacy = LegacyTarget(service.account, service.token, service.auth)
    legacy.stable(daily.STABLE_ASSET)
    daily.old_preview(legacy.auth)
    daily.verified_asset(daily.ALIAS, "/", legacy.auth, verify_headers=True)
    daily.verified_asset(daily.PRODUCT_QC_ALIAS, "/", legacy.auth, verify_headers=True)
    legacy.reference(legacy.previews())


def verify_empty_origin(host, auth):
    status, headers, body = common.request(f"https://{host}/", auth)
    # A newly created Pages project can have Access before a deployable origin.
    provider_timeout = (status == 522 and headers.get("Server", "").lower() == "cloudflare" and
                        bool(headers.get("CF-Ray")) and body.strip() == b"error code: 522")
    require(not headers.get("Location") and (status == 404 or provider_timeout),
            f"Service Auth atau origin kosong belum terverifikasi pada {host} (HTTP {status}).")


def live(token, gate_commit, entries, *, update=False):
    require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate_commit, "Main berubah.")
    daily.cost_sources(token, {"freePlanEvidence": COST_EVIDENCE, "githubBudgetEvidence": COST_EVIDENCE})
    service = Target(*common.pages_credentials(), common.access_credentials())
    if update:
        verify_predecessor(service)
    else:
        service.unused()
    window = qc.input_id("GT2_HOSTED_ACCESS_WINDOW") if os.environ.get("GT2_HOSTED_ACCESS_WINDOW") else None
    require(min(service.pages_expiry(), service.access_expiry(token, window)) >= daily.now() + daily.WINDOW,
            "Jendela kredensial tidak cukup.")
    check_legacy(service)
    wildcard = f"{secrets.token_hex(4)}.{HOST}"
    for host in (HOST, wildcard):
        for path in qc.access_paths(entries):
            verify_private(host, path)
        if host == wildcard or not update:
            verify_empty_origin(host, service.auth)
    print("Target Direct Upload, Access, deployment lama dan bukti Rp0 terverifikasi.", flush=True)
    return service


def deployment_host(deployment):
    location = urlsplit(deployment.get("url") or "")
    immutable = location.netloc
    require(common.matches(common.ID, deployment.get("id")) and location.scheme == "https" and
            immutable_host(immutable) and location.path in ("", "/") and not location.query and not location.fragment and
            qc.aliases(deployment) <= {HOST} and deployment.get("environment") == "production" and
            (deployment.get("latest_stage") or {}).get("status") == "success",
            "Identitas deployment Hosted Connected tidak sah.")
    return immutable


def verify_content(service, hosts, entries, *, headers_path=HEADERS_PATH):
    expected_headers = dict(line.strip().split(": ", 1) for line in headers_path.read_text().splitlines()[1:])
    for host in hosts:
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



def predecessor_host(service, *, still_active=True):
    items = service.deployments()
    previous = [item for item in items if item["id"] == PREDECESSOR]
    require(len(previous) == 1 and common.manifest_digest(PREDECESSOR_ENTRIES) == PREDECESSOR_MANIFEST,
            "Bukti artefak deployment pendahulu tidak cocok.")
    previous = previous[0]
    meta = daily.deployment_info(previous)
    require((meta.get("branch"), meta.get("commit_hash"), meta.get("commit_message")) ==
            (BRANCH, PREDECESSOR_COMMIT, f"GT2 Hosted Connected {PREDECESSOR_RUN}"),
            "Metadata deployment pendahulu tidak cocok.")
    immutable = deployment_host(previous)
    if still_active:
        require(len(items) == len(RETAINED_DEPLOYMENTS) and {item["id"] for item in items} == RETAINED_DEPLOYMENTS and
                (service.production() or {}).get("id") == PREDECESSOR,
                "Deployment aktif bukan pendahulu yang diotorisasi.")
    return immutable


def verify_predecessor(service, *, still_active=True):
    immutable = predecessor_host(service, still_active=still_active)
    verify_content(service, (HOST, immutable) if still_active else (immutable,), PREDECESSOR_ENTRIES)


def verify_live(service, deployment, entries, *, update=False):
    immutable = deployment_host(deployment)
    verify_content(service, (HOST, immutable), entries)
    active = service.production() or {}
    ids = [item["id"] for item in service.deployments()]
    expected = RETAINED_DEPLOYMENTS | {deployment["id"]} if update else {deployment["id"]}
    require(active.get("id") == deployment["id"] and len(ids) == len(expected) and set(ids) == expected,
            "Deployment aktif Connected berubah.")
    if update:
        verify_predecessor(service, still_active=False)
        require((service.production() or {}).get("id") == deployment["id"], "Deployment aktif berubah selama postflight.")
    check_legacy(service)
    print(f"Hosted Connected terverifikasi. Deployment {deployment['id']}. {ORIGIN}/", flush=True)


def main(mode, directory, expected=None):
    entries = manifest(directory)
    digest = common.manifest_digest(entries)
    if mode == "manifest":
        print(digest)
        return
    require(mode in ("preflight", "publish", "update-preflight", "update") and digest == expected,
            "Mode atau hash artefak tidak sah.")
    update = mode in ("update-preflight", "update")
    publish = mode in ("publish", "update")
    gate_commit = common.dispatch_commit()
    commit = os.environ.get("GT2_HOSTED_CANDIDATE")
    require(common.matches(common.SHA, commit), "SHA kandidat Hosted Connected tidak sah.")
    token = os.environ.get("GITHUB_TOKEN")
    require(token, "Token GitHub Actions diperlukan.")
    if update:
        require((commit, digest) == (UPDATE_CANDIDATE, UPDATE_MANIFEST), "Jalur update hanya untuk kandidat PR #104.")
    if publish:
        review_deadline = authorize(token, commit, digest, update=True) if update else authorize(token, commit, digest)
        require(daily.now() + daily.WINDOW <= review_deadline, "Jendela review tidak cukup.")
        run = os.environ.get("GITHUB_RUN_ID")
        require(common.matches(r"[1-9][0-9]*", run) and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
                "Publish memerlukan dispatch baru.")
        daily.once(token, commit, run, workflow=WORKFLOW, job=UPDATE_JOB if update else JOB, all_commits=True,
                   prewrite_rejections=None if update else PREWRITE_REJECTIONS)
    service = live(token, gate_commit, entries, update=True) if update else live(token, gate_commit, entries)
    if publish:
        require(daily.now() + daily.WINDOW <= review_deadline, "Jendela review tidak cukup.")
        require(common.github(token, "/git/ref/heads/main")["object"]["sha"] == gate_commit, "Main berubah selama preflight.")
        if update:
            predecessor_host(service)
        else:
            service.unused()
        deployment = service.upload(directory, set(RETAINED_DEPLOYMENTS) if update else set(), commit, f"GT2 Hosted Connected {run}")
        verify_live(service, deployment, entries, update=update)


if __name__ == "__main__":
    try:
        mode, directory, *expected = sys.argv[1:]
        main(mode, Path(directory), *(expected or [None]))
    except (OSError, GateError, ValueError, KeyError, TypeError) as error:
        print(str(error) if isinstance(error, GateError) else "Input atau hasil verifikasi tidak sah.", file=sys.stderr)
        sys.exit(1)
