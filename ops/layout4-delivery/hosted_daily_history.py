"""Read GitHub's first-attempt job records for Hosted Connected daily uploads."""

from hosted_connected_release import common, require, WORKFLOW

JOB = "Update Hosted Connected v1.0"
UPLOAD_STEP = "Upload the verified Hosted Connected candidate"
RUN_PREFIX = "GT2 Hosted Connected daily-update "
# This legacy job used one combined step. Its log records the exception from verify_empty_origin
# before preflight returned and before service.upload could run.
# https://github.com/rovainc-studio/gajian-terkendali-lab/actions/runs/48942444972/job/150530470036
LEGACY_PREUPLOAD = {
    48942444972: ("8e5f3b2a62d723a7a7809117da5fb2b62a9ddaa9", 150530470036),
}


def previous_upload_runs(token):
    runs = {}
    total = None
    for page in range(1, 11):
        response = common.github(token, f"/actions/workflows/{WORKFLOW}/runs?event=workflow_dispatch&per_page=100&page={page}")
        batch = response["workflow_runs"]
        total = response["total_count"] if total is None else total
        require(isinstance(batch, list) and type(total) is int and
                response["total_count"] == total and 0 <= total < 1000,
                "Riwayat percobaan Hosted belum dapat dipastikan.")
        for item in batch:
            identifier = item["id"]
            require(type(identifier) is int and identifier not in runs, "Riwayat percobaan Hosted berubah.")
            runs[identifier] = item
        if len(batch) < 100:
            require(len(runs) == total, "Riwayat percobaan Hosted belum lengkap.")
            return runs
    raise common.GateError("Riwayat percobaan Hosted terlalu panjang.")


def upload_outcome(run, job, *, split):
    if job.get("conclusion") == "skipped":
        return "pre-upload"
    if split:
        steps = [step for step in job.get("steps", []) if step.get("name") == UPLOAD_STEP]
        if len(steps) == 1 and steps[0].get("status") == "completed":
            if steps[0].get("conclusion") == "success":
                return "uploaded"
            if job.get("conclusion") == "failure" and steps[0].get("conclusion") == "skipped":
                return "pre-upload"
    elif job.get("conclusion") == "failure" and LEGACY_PREUPLOAD.get(run["id"]) == (run.get("head_sha"), job.get("id")):
        return "pre-upload"
    return "uploaded" if not split and job.get("conclusion") == "success" else "ambiguous"


def once(token, candidate, workflow_sha, run_id):
    runs = previous_upload_runs(token)
    current = runs.get(int(run_id), {})
    require(current.get("head_sha") == workflow_sha and current.get("display_title") == RUN_PREFIX + candidate and
            current.get("run_attempt") == 1, "Identitas percobaan Hosted berbeda dari dispatch.")
    for identifier, record in runs.items():
        if identifier == int(run_id):
            continue
        title = record.get("display_title") or ""
        split = title.startswith(RUN_PREFIX)
        if (title[len(RUN_PREFIX):] if split else record.get("head_sha")) != candidate:
            continue
        response = common.github(token, f"/actions/runs/{identifier}/attempts/1/jobs?per_page=100")
        jobs = response["jobs"]
        require(response["total_count"] == len(jobs) < 100, "Riwayat job Hosted belum lengkap.")
        updates = [job for job in jobs if job.get("name") == JOB]
        require(len(updates) <= 1 and (updates or record.get("status") == "completed"),
                "Status job upload Hosted belum dapat dipastikan.")
        for job in updates:
            outcome = upload_outcome(record, job, split=split)
            require(outcome != "uploaded", "Kandidat Hosted sudah berhasil diunggah.")
            require(outcome == "pre-upload", "Hasil upload kandidat Hosted belum pasti. Upload diblokir.")
